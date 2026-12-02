'use client';

import { useEffect } from 'react';
import { ExternalLink, Sparkles, X } from 'lucide-react';
import { useCosmicStore } from '@/store/useCosmicStore';

interface CreditSource {
  readonly id: string;
  readonly name: string;
  readonly license: string;
  readonly scopeZh: string;
  readonly url: string;
}

const CREDIT_SOURCES: readonly CreditSource[] = [
  {
    id: 'solar-system-scope',
    name: 'Solar System Scope',
    license: 'CC BY 4.0',
    scopeZh: '太阳系行星、月球与星空背景高分辨率等距柱状贴图（2K / 4K WebP 降级兼容）。',
    url: 'https://www.solarsystemscope.com/textures/',
  },
  {
    id: 'nasa',
    name: 'NASA 3D Resources & NASA SVS',
    license: 'Public Domain',
    scopeZh: '国际空间站（ISS）结构参考、地球夜间城市灯光与太阳系科学观测影像资料。',
    url: 'https://science.nasa.gov/3d-resources/',
  },
  {
    id: 'esa-jwst',
    name: 'ESA / Hubble & JWST',
    license: 'CC BY 4.0',
    scopeZh: '猎户座大星云、船底座大星云、创生之柱、环状星云与螺旋星云等深空观测影像参考。',
    url: 'https://esawebb.org/',
  },
  {
    id: 'hyg',
    name: 'HYG Star Database',
    license: 'CC BY-SA 4.0',
    scopeZh: '经开源授权核实的真实色温恒星表子集（赤经、赤纬、视星等与 B-V 色指数，驱动深空天球）。',
    url: 'https://github.com/astronexus/HYG-Database',
  },
  {
    id: 'stellarium-art',
    name: 'Johan Meuris / Stellarium',
    license: 'Free Art License 1.3',
    scopeZh: '深空天球 20 个古典星座插画与 J2000 三星锚点配准数据（经银灰哑光透明通道风格化处理）。',
    url: 'https://github.com/Stellarium/stellarium/tree/master/skycultures/modern',
  },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  return target.isContentEditable || target.closest('[contenteditable="true"]') !== null;
}

export function CreditsModal() {
  const creditsOpen = useCosmicStore((state) => state.creditsOpen);
  const setCreditsOpen = useCosmicStore((state) => state.setCreditsOpen);

  useEffect(() => {
    if (!creditsOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) {
        return;
      }
      event.preventDefault();
      setCreditsOpen(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [creditsOpen, setCreditsOpen]);

  if (!creditsOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-modal-title"
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[rgba(6,9,16,0.82)] p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          setCreditsOpen(false);
        }
      }}
    >
      <div className="cosmos-glass relative w-full max-w-lg rounded-sm border border-white/10 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-amber-200/80" />
            <div>
              <h2
                id="credits-modal-title"
                className="font-mono text-xs font-medium tracking-[0.22em] text-slate-100 uppercase"
              >
                DATA &amp; ASSET CREDITS
              </h2>
              <p className="text-[11px] font-extralight tracking-widest text-slate-400">
                天文数据与开源素材署名致谢
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCreditsOpen(false)}
            aria-label="关闭致谢弹窗"
            className="rounded-sm p-1.5 text-slate-400 transition hover:bg-white/5 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Credits list */}
        <div className="divide-y divide-white/5 px-5 py-2">
          {CREDIT_SOURCES.map((source) => (
            <div key={source.id} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-sky-200 transition hover:text-sky-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60"
                >
                  <span>{source.name}</span>
                  <ExternalLink className="h-3 w-3 opacity-70" />
                </a>
                <span className="rounded-sm border border-amber-200/25 bg-amber-200/5 px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-amber-200/85">
                  {source.license}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300/85">
                {source.scopeZh}
              </p>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/10 px-5 py-3 text-[11px] text-slate-500">
          <span>
            未配置外部贴图时自动降级为程序化 GLSL 天体着色器。
          </span>
          <span className="hidden shrink-0 font-mono text-[10px] tracking-widest text-slate-500 uppercase sm:inline">
            ESC 关闭
          </span>
        </div>
      </div>
    </div>
  );
}

export default CreditsModal;
