'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useCosmicStore } from '@/store/useCosmicStore';

interface AstronomicalQuote {
  readonly zh: string;
  readonly author: string;
}

const ASTRONOMICAL_QUOTES: readonly AstronomicalQuote[] = [
  {
    zh: '我们是由星尘构成的，我们是宇宙认识自身的方式。',
    author: 'Carl Sagan',
  },
  {
    zh: '在某个遥远的地方，总有不可思议的事物等待被发现。',
    author: 'Carl Sagan',
  },
  {
    zh: '仰望星空，而非低头看脚下；试着理解你所见的一切。',
    author: 'Stephen Hawking',
  },
  {
    zh: '宇宙不仅比我们想象的更奇特，甚至比我们所能想象的更奇特。',
    author: 'J. B. S. Haldane',
  },
  {
    zh: '装备着五官，人类探索着周遭的宇宙，并将这场冒险称为科学。',
    author: 'Edwin Hubble',
  },
  {
    zh: '天体的运动不过是一首永恒的复调乐章，唯有理性方能聆听。',
    author: 'Johannes Kepler',
  },
  {
    zh: '黑夜足够深沉时，我们才能看见星辰。',
    author: 'Ralph Waldo Emerson',
  },
  {
    zh: '每当你望向夜空，你凝视的都是光阴跨越光年寄来的信笺。',
    author: 'Cosmographia Log',
  },
];

const ROTATION_INTERVAL_MS = 18_000;

export function AstronomicalVoices() {
  const reducedMotion = useCosmicStore((state) => state.reducedMotion);
  const [quoteIndex, setQuoteIndex] = useState(0);

  const cycleQuote = useCallback(() => {
    setQuoteIndex((prev) => {
      if (ASTRONOMICAL_QUOTES.length <= 1) return 0;
      const offset = 1 + Math.floor(Math.random() * (ASTRONOMICAL_QUOTES.length - 1));
      return (prev + offset) % ASTRONOMICAL_QUOTES.length;
    });
  }, []);

  useEffect(() => {
    if (reducedMotion) return;

    const timer = window.setInterval(() => {
      setQuoteIndex((prev) => (prev + 1) % ASTRONOMICAL_QUOTES.length);
    }, ROTATION_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  const quote = ASTRONOMICAL_QUOTES[quoteIndex] ?? ASTRONOMICAL_QUOTES[0];

  return (
    <header className="pointer-events-none flex max-w-xs flex-col gap-2 select-none sm:max-w-sm">
      {/* Brand lockup */}
      <div className="flex flex-col">
        <h1 className="font-mono text-xs font-medium tracking-[0.28em] text-slate-100 uppercase sm:text-sm">
          C O S M O G R A P H I A
        </h1>
        <p className="mt-1 text-[11px] font-extralight tracking-[0.38em] text-slate-400">
          宇 宙 纪 实 录
        </p>
      </div>

      {/* Subtle hairline divider */}
      <div className="h-px w-24 bg-gradient-to-r from-white/20 to-transparent" />

      {/* Rotating astronomical quote */}
      <div className="group pointer-events-auto flex items-start gap-2">
        <blockquote className="text-[11px] leading-relaxed text-slate-300/80 transition-opacity duration-500">
          <p className="line-clamp-2">&ldquo;{quote.zh}&rdquo;</p>
          <footer className="mt-0.5 font-mono text-[10px] tracking-[0.16em] text-slate-500 uppercase">
            — {quote.author}
          </footer>
        </blockquote>
        <button
          type="button"
          onClick={cycleQuote}
          aria-label="切换下一条天文语录"
          title="切换天文语录"
          className="mt-0.5 shrink-0 rounded-sm p-1 text-slate-500 opacity-0 transition hover:bg-white/5 hover:text-slate-200 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/50 group-hover:opacity-100"
        >
          <RefreshCw className="h-3 w-3" />
        </button>
      </div>
    </header>
  );
}

export default AstronomicalVoices;
