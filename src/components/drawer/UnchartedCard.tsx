'use client';

import React from 'react';
import {
  Clock,
  Compass,
  Info,
  Orbit,
  Radio,
  Ruler,
  Scale,
  Sparkles,
  Thermometer,
} from 'lucide-react';
import { getCelestialAstronomyProfile } from '@/data/celestialProfiles';
import { formatDEC, formatRA } from '@/lib/astro';
import type { CelestialNode } from '@/types/cosmic';

export interface UnchartedCardProps {
  body: CelestialNode;
  isAdmin?: boolean;
  isUncharted?: boolean;
  contentModeEnabled?: boolean;
  onCreateFirst?: (celestialId: string) => void;
}

interface StatRow {
  label: string;
  value: string;
  icon: React.ReactNode;
}

const VIEW_MODE_LABEL: Record<CelestialNode['viewMode'], string> = {
  solar: 'SOLAR SYSTEM · 太阳系',
  milky_way: 'MILKY WAY · 银河系',
  deep_space: 'DEEP SPACE · 深空天球',
};

export function UnchartedCard({
  body,
}: UnchartedCardProps): React.ReactElement {
  const profile = getCelestialAstronomyProfile(body);

  const stats: StatRow[] = [
    {
      label: '天体分类',
      value: body.physical.spectralOrClass,
      icon: <Sparkles className="h-3.5 w-3.5 text-sky-300/80" />,
    },
    {
      label: '空间距离',
      value: body.physical.distanceDisplay,
      icon: <Orbit className="h-3.5 w-3.5 text-sky-300/80" />,
    },
    {
      label: '估算质量',
      value: body.physical.massDisplay,
      icon: <Scale className="h-3.5 w-3.5 text-sky-300/80" />,
    },
  ];

  if (typeof body.physical.diameterKm === 'number') {
    stats.push({
      label: '赤道直径',
      value: `${body.physical.diameterKm.toLocaleString('en-US')} km`,
      icon: <Ruler className="h-3.5 w-3.5 text-sky-300/80" />,
    });
  }

  if (body.physical.temperatureDisplay) {
    stats.push({
      label: '特征温度',
      value: body.physical.temperatureDisplay,
      icon: <Thermometer className="h-3.5 w-3.5 text-amber-200/80" />,
    });
  }

  if (body.physical.orbitalPeriodDisplay) {
    stats.push({
      label: '轨道周期',
      value: body.physical.orbitalPeriodDisplay,
      icon: <Clock className="h-3.5 w-3.5 text-sky-300/80" />,
    });
  }

  if (body.galactic) {
    stats.push({
      label: '距地光年',
      value: `${body.galactic.distanceLy.toLocaleString('en-US')} ly${body.galactic.isExtragalactic ? ' (河外)' : ''}`,
      icon: <Compass className="h-3.5 w-3.5 text-sky-300/80" />,
    });
  }

  if (body.equatorial) {
    const magPart =
      typeof body.equatorial.magnitude === 'number'
        ? ` · m=${body.equatorial.magnitude}`
        : '';
    stats.push({
      label: '赤道坐标',
      value: `RA ${formatRA(body.equatorial.raHours)} · DEC ${formatDEC(body.equatorial.decDeg)}${magPart}`,
      icon: <Radio className="h-3.5 w-3.5 text-amber-200/80" />,
    });
  }

  for (const metric of profile.extendedMetrics) {
    if (stats.some((s) => s.label === metric.label)) continue;
    stats.push({
      label: metric.label,
      value: metric.value,
      icon: <Info className="h-3.5 w-3.5 text-amber-200/75" />,
    });
  }

  return (
    <div className="space-y-5">
      {/* Pure Celestial Hero Telemetry Card */}
      <section className="relative overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full opacity-20 blur-2xl"
          style={{
            background: `radial-gradient(circle, ${body.accentColor}, ${body.themeColor} 55%, transparent 75%)`,
          }}
        />

        <div className="relative flex items-start gap-4">
          <div
            className="mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/15"
            style={{
              background: `radial-gradient(circle at 32% 32%, ${body.accentColor}, ${body.themeColor} 65%, rgba(4,6,13,0.95))`,
              boxShadow: `0 0 22px -4px ${body.themeColor}88`,
            }}
          />

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-white/15 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-300">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: body.accentColor }}
                />
                CELESTIAL DOSSIER · 概况档案
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">
                {VIEW_MODE_LABEL[body.viewMode]}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2 className="text-xl font-medium tracking-wide text-slate-100">
                {body.nameZh}
              </h2>
              <span className="font-mono text-xs uppercase tracking-[0.22em] text-slate-400">
                {body.nameEn}
              </span>
            </div>

            <p className="text-xs text-slate-400">
              {profile.astronomySubtitleZh}
            </p>
          </div>
        </div>

        <p className="relative mt-4 border-t border-white/10 pt-3.5 text-sm leading-relaxed text-slate-300">
          {profile.overviewZh}
        </p>
      </section>

      {/* Physical Telemetry Grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            PHYSICAL PARAMETERS // 天文物理参数
          </h3>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
            CAT #{body.id.toUpperCase()}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border border-white/10 bg-white/[0.025] px-3.5 py-2.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                {stat.icon}
                <span>{stat.label}</span>
              </div>
              <div className="mt-1 break-words font-mono text-xs text-slate-100">
                {stat.value}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Enriched Astronomical Science Notes */}
      {profile.scienceNotes.length > 0 && (
        <section className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-4">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            OBSERVATION NOTES // 天文科普札记
          </h3>
          <ul className="space-y-2.5 text-sm leading-relaxed text-slate-300">
            {profile.scienceNotes.map((note, idx) => (
              <li key={note} className="flex items-start gap-2.5">
                <span className="mt-0.5 font-mono text-[10px] text-sky-300/75">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default UnchartedCard;
