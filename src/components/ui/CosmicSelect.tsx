'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface CosmicSelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  group?: string;
  mono?: boolean;
}

export interface CosmicSelectProps<T extends string = string> {
  id?: string;
  value: T;
  options: ReadonlyArray<CosmicSelectOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  accent?: 'sky' | 'amber';
  mono?: boolean;
  className?: string;
}

interface OptionGroup<T extends string> {
  group: string | null;
  items: Array<{ option: CosmicSelectOption<T>; flatIndex: number }>;
}

/**
 * Custom deep-space frosted-glass select dropdown replacing native OS `<select>` popups.
 * Supports grouped options, keyboard navigation (ArrowUp/ArrowDown/Enter/Escape),
 * outside-click dismissal, and stops Escape propagation so parent modals stay open.
 */
export function CosmicSelect<T extends string = string>({
  id,
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  placeholder = '请选择',
  size = 'md',
  accent = 'sky',
  mono = false,
  className = '',
}: CosmicSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [menuStyle, setMenuStyle] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
  } | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const computeMenuPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return null;
    const rect = triggerEl.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < 250 && spaceAbove > spaceBelow;
    return openUpward
      ? {
          left: rect.left,
          width: rect.width,
          bottom: window.innerHeight - rect.top + 6,
        }
      : {
          left: rect.left,
          width: rect.width,
          top: rect.bottom + 6,
        };
  }, []);

  const selectedIndex = useMemo(
    () => options.findIndex((item) => item.value === value),
    [options, value]
  );

  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const groupedOptions = useMemo<Array<OptionGroup<T>>>(() => {
    const groups: Array<OptionGroup<T>> = [];
    const groupMap = new Map<string | null, OptionGroup<T>>();

    options.forEach((option, flatIndex) => {
      const groupKey = option.group ?? null;
      let bucket = groupMap.get(groupKey);
      if (!bucket) {
        bucket = { group: groupKey, items: [] };
        groupMap.set(groupKey, bucket);
        groups.push(bucket);
      }
      bucket.items.push({ option, flatIndex });
    });

    return groups;
  }, [options]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setHighlightedIndex(-1);
  }, []);

  const openMenu = useCallback(() => {
    if (disabled || options.length === 0) return;

    const pos = computeMenuPosition();
    if (pos) {
      setMenuStyle(pos);
    }

    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [computeMenuPosition, disabled, options.length, selectedIndex]);

  const handleToggle = useCallback(() => {
    if (open) {
      closeMenu();
    } else {
      openMenu();
    }
  }, [closeMenu, open, openMenu]);

  const handleSelect = useCallback(
    (nextValue: T) => {
      onChange(nextValue);
      closeMenu();
      triggerRef.current?.focus();
    },
    [closeMenu, onChange]
  );

  // Close on outside pointerdown or Escape; reposition portal cleanly on resize/scroll
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        (rootRef.current?.contains(target) || listRef.current?.contains(target))
      ) {
        return;
      }
      closeMenu();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        triggerRef.current?.focus();
      }
    };

    const handleReposition = (event: Event) => {
      if (
        event.type === 'scroll' &&
        event.target instanceof Node &&
        listRef.current?.contains(event.target)
      ) {
        return;
      }
      const nextPos = computeMenuPosition();
      if (nextPos) {
        setMenuStyle(nextPos);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [closeMenu, computeMenuPosition, open]);

  // Keep active option visible inside the scrollable menu
  useEffect(() => {
    if (!open || highlightedIndex < 0) return;
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, open]);

  const handleTriggerKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    if (disabled) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((prev) =>
          options.length === 0 ? -1 : (prev + 1) % options.length
        );
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((prev) =>
          options.length === 0
            ? -1
            : prev <= 0
              ? options.length - 1
              : prev - 1
        );
      }
      return;
    }

    if (event.key === 'Home' && open) {
      event.preventDefault();
      setHighlightedIndex(0);
      return;
    }

    if (event.key === 'End' && open) {
      event.preventDefault();
      setHighlightedIndex(options.length - 1);
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      if (open && highlightedIndex >= 0 && highlightedIndex < options.length) {
        event.preventDefault();
        handleSelect(options[highlightedIndex].value);
      } else if (!open) {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (event.key === 'Tab' && open) {
      closeMenu();
    }
  };

  const focusRingClass =
    accent === 'amber'
      ? open
        ? 'bg-white/[0.08] ring-1 ring-amber-200/35'
        : 'bg-white/[0.04] hover:bg-white/[0.07] focus:ring-1 focus:ring-amber-200/35'
      : open
        ? 'bg-white/[0.08] ring-1 ring-sky-300/35'
        : 'bg-white/[0.04] hover:bg-white/[0.07] focus:ring-1 focus:ring-sky-300/35';

  const sizeClass =
    size === 'sm' ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs';

  const portalMenu =
    open && menuStyle && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              left: `${menuStyle.left}px`,
              width: `${menuStyle.width}px`,
              top: menuStyle.top !== undefined ? `${menuStyle.top}px` : undefined,
              bottom:
                menuStyle.bottom !== undefined ? `${menuStyle.bottom}px` : undefined,
            }}
            className="z-[90] max-h-64 overflow-y-auto rounded-xl border border-white/[0.12] bg-[rgba(10,14,26,0.96)] p-1.5 shadow-[0_24px_60px_rgba(0,0,0,0.82)] backdrop-blur-2xl"
          >
            {groupedOptions.map((bucket, groupIdx) => (
              <div
                key={bucket.group ?? `__group_${groupIdx}`}
                className={groupIdx > 0 ? 'mt-1 border-t border-white/[0.08] pt-1' : ''}
              >
                {bucket.group && (
                  <div className="px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">
                    {bucket.group}
                  </div>
                )}

                {bucket.items.map(({ option, flatIndex }) => {
                  const isSelected = option.value === value;
                  const isHighlighted = flatIndex === highlightedIndex;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-option-index={flatIndex}
                      onMouseEnter={() => setHighlightedIndex(flatIndex)}
                      onMouseDown={(event) => {
                        event.preventDefault();
                      }}
                      onClick={() => handleSelect(option.value)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                        size === 'sm' ? 'text-[11px]' : 'text-xs'
                      } ${mono || option.mono ? 'font-mono' : ''} ${
                        isSelected
                          ? accent === 'amber'
                            ? 'bg-amber-200/15 text-amber-100'
                            : 'bg-sky-400/15 text-sky-100'
                          : isHighlighted
                            ? 'bg-white/10 text-slate-100'
                            : 'text-slate-300 hover:bg-white/5 hover:text-slate-100'
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        <span>{option.label}</span>
                        {option.hint ? (
                          <span className="ml-1.5 text-[11px] text-slate-400">
                            — {option.hint}
                          </span>
                        ) : null}
                      </span>
                      {isSelected ? (
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 ${
                            accent === 'amber' ? 'text-amber-200' : 'text-sky-300'
                          }`}
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={rootRef} className={`relative w-full ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={disabled}
        onClick={handleToggle}
        onKeyDown={handleTriggerKeyDown}
        className={`flex w-full items-center justify-between gap-2 rounded-lg text-left text-slate-100 transition-colors focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 ${sizeClass} ${focusRingClass} ${
          mono ? 'font-mono' : ''
        }`}
      >
        <span className="min-w-0 flex-1 truncate">
          {selectedOption ? (
            <>
              <span className="text-slate-100">{selectedOption.label}</span>
              {selectedOption.hint ? (
                <span className="ml-1.5 text-slate-400">
                  — {selectedOption.hint}
                </span>
              ) : null}
            </>
          ) : (
            <span className="text-slate-500">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-sky-300' : ''
          }`}
        />
      </button>

      {portalMenu}
    </div>
  );
}
