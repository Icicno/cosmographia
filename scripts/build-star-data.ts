#!/usr/bin/env node
/**
 * Offline HYG star catalog preprocessing script.
 *
 * Converts a local HYG v3/v4 CSV file (e.g. `hygdata_v3.csv` or `hyg_v41.csv`)
 * into a lightweight, zero-network-dependency TypeScript module matching the
 * `CatalogStar` schema in `src/data/stars.ts`.
 *
 * Usage:
 *   npx tsx scripts/build-star-data.ts --input ./data/hygdata_v3.csv --output ./src/data/stars.generated.ts --max-mag 6.5 --limit 2500
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

export interface ParsedHygStar {
  id: number;
  ra: number;
  dec: number;
  mag: number;
  bv: number;
  name?: string;
  con?: string;
}

export interface BuildStarOptions {
  maxMag: number;
  limit: number;
}

/**
 * Parse a single RFC-4180 CSV line supporting quoted fields and escaped quotes.
 */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }

  fields.push(current.trim());
  return fields;
}

/**
 * Parse raw HYG CSV text into sorted compact star entries (excluding Sol).
 */
export function parseHygCsv(
  csvText: string,
  options: BuildStarOptions = { maxMag: 6.5, limit: 2500 }
): ParsedHygStar[] {
  const lines = csvText.split(/\r?\n/);
  if (lines.length < 2) {
    throw new Error('HYG CSV appears empty or missing header row.');
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idxId = headers.indexOf('id');
  const idxHip = headers.indexOf('hip');
  const idxRa = headers.indexOf('ra');
  const idxDec = headers.indexOf('dec');
  const idxMag = headers.indexOf('mag');
  const idxCi = headers.indexOf('ci');
  const idxProper = headers.indexOf('proper');
  const idxCon = headers.indexOf('con');

  if (idxRa < 0 || idxDec < 0 || idxMag < 0) {
    throw new Error(
      'HYG CSV header must contain at least `ra`, `dec`, and `mag` columns.'
    );
  }

  const stars: ParsedHygStar[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const rawLine = lines[i];
    if (!rawLine || rawLine.trim().length === 0) continue;

    const cols = parseCsvLine(rawLine);
    const ra = Number.parseFloat(cols[idxRa] ?? '');
    const dec = Number.parseFloat(cols[idxDec] ?? '');
    const mag = Number.parseFloat(cols[idxMag] ?? '');

    if (!Number.isFinite(ra) || !Number.isFinite(dec) || !Number.isFinite(mag)) {
      continue;
    }

    // Skip Sol and stars fainter than cutoff
    const properRaw = idxProper >= 0 ? (cols[idxProper] ?? '').trim() : '';
    if (properRaw === 'Sol' || mag < -20 || mag > options.maxMag) {
      continue;
    }

    const ciRaw = idxCi >= 0 ? Number.parseFloat(cols[idxCi] ?? '') : Number.NaN;
    const bv = Number.isFinite(ciRaw)
      ? Math.max(-0.4, Math.min(2.2, ciRaw))
      : 0.4;

    const hipVal = idxHip >= 0 ? Number.parseInt(cols[idxHip] ?? '', 10) : Number.NaN;
    const idVal = idxId >= 0 ? Number.parseInt(cols[idxId] ?? '', 10) : i;
    const id = Number.isFinite(hipVal) && hipVal > 0 ? hipVal : idVal;

    const conRaw = idxCon >= 0 ? (cols[idxCon] ?? '').trim() : '';

    const normalizedRa = ((ra % 24) + 24) % 24;
    const clampedDec = Math.max(-90, Math.min(90, dec));

    stars.push({
      id,
      ra: Number(normalizedRa.toFixed(4)),
      dec: Number(clampedDec.toFixed(4)),
      mag: Number(mag.toFixed(2)),
      bv: Number(bv.toFixed(2)),
      ...(properRaw ? { name: properRaw } : {}),
      ...(conRaw ? { con: conRaw } : {}),
    });
  }

  stars.sort((a, b) => a.mag - b.mag);
  return stars.slice(0, Math.max(1, options.limit));
}

/**
 * Serialize parsed HYG stars into a compact, zero-dependency TypeScript module.
 */
export function formatStarModule(stars: readonly ParsedHygStar[]): string {
  const rows = stars.map((star) => {
    const tuple: (number | string)[] = [
      star.id,
      star.ra,
      star.dec,
      star.mag,
      star.bv,
    ];
    if (star.name || star.con) {
      tuple.push(star.name ?? '');
      if (star.con) {
        tuple.push(star.con);
      }
    }
    return `  ${JSON.stringify(tuple)},`;
  });

  return [
    '/**',
    ' * Auto-generated offline by `scripts/build-star-data.ts` from a local HYG CSV catalog.',
    ` * Total stars: ${stars.length}`,
    ' */',
    '',
    'export type CompactHygTuple = readonly [',
    '  id: number,',
    '  ra: number,',
    '  dec: number,',
    '  mag: number,',
    '  bv: number,',
    '  name?: string,',
    '  con?: string,',
    '];',
    '',
    'export const HYG_STAR_TUPLES: readonly CompactHygTuple[] = [',
    ...rows,
    '];',
    '',
  ].join('\n');
}

function parseCliArgs(argv: readonly string[]): {
  input: string;
  output: string;
  maxMag: number;
  limit: number;
} {
  let input = path.resolve(process.cwd(), 'data/hygdata_v3.csv');
  let output = path.resolve(process.cwd(), 'src/data/stars.generated.ts');
  let maxMag = 6.5;
  let limit = 2500;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    if ((arg === '--input' || arg === '-i') && next) {
      input = path.resolve(process.cwd(), next);
      i += 1;
    } else if ((arg === '--output' || arg === '-o') && next) {
      output = path.resolve(process.cwd(), next);
      i += 1;
    } else if (arg === '--max-mag' && next) {
      const parsed = Number.parseFloat(next);
      if (Number.isFinite(parsed)) maxMag = parsed;
      i += 1;
    } else if (arg === '--limit' && next) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed > 0) limit = parsed;
      i += 1;
    }
  }

  return { input, output, maxMag, limit };
}

function runCli(): void {
  const { input, output, maxMag, limit } = parseCliArgs(process.argv.slice(2));

  if (!fs.existsSync(input)) {
    process.stderr.write(
      `[build-star-data] Local HYG CSV not found: ${input}\n` +
        'Download an offline HYG v3/v4 CSV file locally and rerun:\n' +
        '  npx tsx scripts/build-star-data.ts --input ./data/hygdata_v3.csv --output ./src/data/stars.generated.ts\n'
    );
    process.exitCode = 1;
    return;
  }

  const csvText = fs.readFileSync(input, 'utf8');
  const stars = parseHygCsv(csvText, { maxMag, limit });
  const moduleSource = formatStarModule(stars);

  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, moduleSource, 'utf8');

  process.stdout.write(
    `[build-star-data] Wrote ${stars.length} stars (mag <= ${maxMag}) to ${output}\n`
  );
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  path.basename(process.argv[1]).startsWith('build-star-data');

if (isDirectExecution) {
  runCli();
}
