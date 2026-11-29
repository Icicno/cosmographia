'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCosmicStore } from '@/store/useCosmicStore';

interface AuthStatusResponse {
  authenticated?: boolean;
  expires_at?: string | null;
}

interface LoginResponse {
  authenticated?: boolean;
  error?: string;
  retry_after_seconds?: number;
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(
    target.closest('[contenteditable="true"], [contenteditable=""]')
  );
}

function AdminAuthDialog({ onClose }: { onClose: () => void }) {
  const isAdminAuthenticated = useCosmicStore(
    (state) => state.isAdminAuthenticated
  );
  const setAdminAuthenticated = useCosmicStore(
    (state) => state.setAdminAuthenticated
  );
  const setAdminAuthModalOpen = useCosmicStore(
    (state) => state.setAdminAuthModalOpen
  );
  const setAdminConsoleOpen = useCosmicStore(
    (state) => state.setAdminConsoleOpen
  );
  const refreshIndex = useCosmicStore((state) => state.refreshIndex);

  const [commanderKey, setCommanderKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);

  const openConsoleAfterAuth = useCallback(async () => {
    setAdminAuthenticated(true);
    setAdminAuthModalOpen(false);
    setAdminConsoleOpen(true);
    await refreshIndex();
  }, [
    refreshIndex,
    setAdminAuthModalOpen,
    setAdminAuthenticated,
    setAdminConsoleOpen,
  ]);

  // Verify existing session when modal opens so already-authenticated admins jump straight in.
  useEffect(() => {
    let cancelled = false;

    async function checkExistingSession() {
      if (isAdminAuthenticated) {
        await openConsoleAfterAuth();
        return;
      }

      try {
        const res = await fetch('/api/auth/status', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });

        if (cancelled) return;

        if (res.ok) {
          const data = (await res.json()) as AuthStatusResponse;
          if (data.authenticated) {
            await openConsoleAfterAuth();
            return;
          }
        }
      } catch {
        // Fall through to manual key input if status check fails.
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
          window.requestAnimationFrame(() => {
            inputRef.current?.focus();
          });
        }
      }
    }

    void checkExistingSession();
    return () => {
      cancelled = true;
    };
  }, [isAdminAuthenticated, openConsoleAfterAuth]);

  // Local Escape listener strictly ignoring editable inputs.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') {
        return;
      }
      if (isEditableEventTarget(event.target)) {
        return;
      }
      event.preventDefault();
      onClose();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Live 1-second countdown for 429 / backoff retry_after_seconds.
  const isCoolingDown = cooldownSeconds > 0;
  useEffect(() => {
    if (!isCoolingDown) {
      return;
    }

    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [isCoolingDown]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || cooldownSeconds > 0) {
      return;
    }

    const trimmed = commanderKey.trim();
    if (!trimmed) {
      setErrorMessage('请输入 Commander Key');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key: trimmed }),
      });

      const payload = (await response
        .json()
        .catch(() => ({}))) as LoginResponse;

      if (response.ok && payload.authenticated) {
        setCommanderKey('');
        await openConsoleAfterAuth();
        return;
      }

      const retryAfter =
        typeof payload.retry_after_seconds === 'number' &&
        Number.isFinite(payload.retry_after_seconds) &&
        payload.retry_after_seconds > 0
          ? Math.ceil(payload.retry_after_seconds)
          : 0;

      if (response.status === 429) {
        const waitSeconds = retryAfter > 0 ? retryAfter : 30;
        setCooldownSeconds(waitSeconds);
        setErrorMessage(
          payload.error ??
            `验证失败次数过多，请在 ${waitSeconds} 秒后重试。`
        );
        return;
      }

      if (retryAfter > 0) {
        setCooldownSeconds(retryAfter);
      }

      if (response.status === 401) {
        setErrorMessage(
          retryAfter > 0
            ? `密钥无效，已触发退避保护，请 ${retryAfter} 秒后重试。`
            : '密钥无效，请检查后重试。'
        );
        return;
      }

      if (response.status === 503) {
        setErrorMessage('服务端尚未配置管理员鉴权密钥（ADMIN_SECRET_KEY / JWT_SECRET）。');
        return;
      }

      setErrorMessage(payload.error ?? `认证失败（HTTP ${response.status}）`);
    } catch {
      setErrorMessage('网络异常，无法连接鉴权接口。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center bg-[rgba(6,9,16,0.82)] px-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="commander-auth-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative w-full max-w-lg rounded-sm border border-amber-200/30 bg-[rgba(10,14,24,0.88)] p-6 shadow-2xl shadow-black/60 backdrop-blur-md">
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭认证弹窗"
          className="absolute right-3.5 top-3.5 rounded-sm p-1.5 text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-amber-200/30 bg-amber-200/10 text-amber-200">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-amber-200/80">
              COSMOGRAPHIA // SECURITY GATE
            </p>
            <h2
              id="commander-auth-title"
              className="mt-0.5 font-mono text-sm font-medium tracking-[0.18em] text-slate-100"
            >
              ENTER COMMANDER KEY
            </h2>
          </div>
        </div>

        {checkingSession ? (
          <div className="flex items-center justify-center gap-2.5 py-8 font-mono text-xs tracking-wider text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
            <span>VERIFYING ACTIVE SESSION...</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="commander-key-input"
                className="mb-1.5 flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.15em] text-slate-400"
              >
                <span>COMMANDER KEY</span>
                <span className="text-[10px] text-slate-500">HTTPONLY JWT</span>
              </label>
              <div className="relative flex items-center">
                <KeyRound className="pointer-events-none absolute left-3 h-4 w-4 text-slate-500" />
                <input
                  ref={inputRef}
                  id="commander-key-input"
                  name="commanderKey"
                  type={showKey ? 'text' : 'password'}
                  value={commanderKey}
                  onChange={(event) => setCommanderKey(event.target.value)}
                  placeholder="ENTER COMMANDER KEY"
                  autoComplete="current-password"
                  disabled={submitting}
                  className="w-full rounded-sm border border-white/15 bg-[rgba(4,6,13,0.85)] py-2.5 pl-9 pr-10 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-200/50 focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                  className="absolute right-2.5 rounded-sm p-1 text-slate-400 transition-colors hover:text-slate-200"
                >
                  {showKey ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {cooldownSeconds > 0 && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2.5 rounded-sm border border-amber-300/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200"
              >
                <Clock className="h-4 w-4 shrink-0 text-amber-300" />
                <div className="flex-1">
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em]">
                    BACKOFF ACTIVE · RETRY IN {cooldownSeconds}S
                  </p>
                  <p className="mt-0.5 text-amber-100/80">
                    触发频次退避保护，请等待 {cooldownSeconds} 秒后再尝试验证。
                  </p>
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-sm border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="font-mono text-[10px] tracking-[0.12em] text-slate-500">
                PRESS ESC OUTSIDE INPUT TO CLOSE
              </span>
              <div className="flex shrink-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-w-[84px] shrink-0 items-center justify-center whitespace-nowrap rounded-sm border border-white/15 px-4 py-1.5 text-xs text-slate-300 transition-colors hover:border-white/25 hover:bg-white/5 hover:text-slate-100"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting || cooldownSeconds > 0}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm border border-amber-200/40 bg-amber-200/15 px-4 py-1.5 font-mono text-xs tracking-[0.12em] text-amber-100 transition-colors hover:bg-amber-200/25 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>VERIFYING</span>
                    </>
                  ) : cooldownSeconds > 0 ? (
                    <span>WAIT {cooldownSeconds}S</span>
                  ) : (
                    <span>AUTHORIZE</span>
                  )}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export function AdminAuthModal() {
  const adminAuthModalOpen = useCosmicStore(
    (state) => state.adminAuthModalOpen
  );
  const setAdminAuthModalOpen = useCosmicStore(
    (state) => state.setAdminAuthModalOpen
  );
  const setAdminAuthenticated = useCosmicStore(
    (state) => state.setAdminAuthenticated
  );
  const refreshIndex = useCosmicStore((state) => state.refreshIndex);

  // Hydrate existing HttpOnly admin session once on app mount.
  useEffect(() => {
    let cancelled = false;

    async function hydrateAuthStatus() {
      try {
        const res = await fetch('/api/auth/status', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (cancelled || !res.ok) {
          return;
        }
        const data = (await res.json()) as AuthStatusResponse;
        if (!cancelled && data.authenticated) {
          setAdminAuthenticated(true);
          await refreshIndex();
        }
      } catch {
        // Ignore silent session hydration network errors.
      }
    }

    void hydrateAuthStatus();
    return () => {
      cancelled = true;
    };
  }, [refreshIndex, setAdminAuthenticated]);

  const handleClose = useCallback(() => {
    setAdminAuthModalOpen(false);
  }, [setAdminAuthModalOpen]);

  if (!adminAuthModalOpen) {
    return null;
  }

  return <AdminAuthDialog onClose={handleClose} />;
}

export default AdminAuthModal;
