import fs from 'node:fs';
import type { MediaType } from './types';

interface PluginConfig {
  customDateFormat?: string;
  imageFolder?: string;
  movieFolder?: string;
  seriesFolder?: string;
  propertyMap?: Record<string, Record<string, string | null>>;
}

let cached: PluginConfig | null | undefined;

function loadPluginConfig(): PluginConfig {
  if (cached !== undefined) return cached ?? {};
  try {
    const raw = fs.readFileSync(new URL('../data/plugin-config.json', import.meta.url), 'utf8');
    cached = JSON.parse(raw) as PluginConfig;
  } catch {
    cached = {};
  }
  return cached;
}

export function getPluginConfig(): PluginConfig {
  return loadPluginConfig();
}

/** Effective property name for a canonical Media DB field. */
export function effectiveKey(type: MediaType, canonical: string): string | null {
  const map = getPluginConfig().propertyMap?.[type];
  if (!map) return canonical;
  if (Object.prototype.hasOwnProperty.call(map, canonical)) {
    return map[canonical];
  }
  return canonical;
}

/**
 * Pick a field by canonical name, honouring remaps and falling back to the
 * canonical name when a partially-renamed vault is missing the effective one.
 */
export function pick(
  data: Record<string, unknown>,
  type: MediaType,
  canonical: string,
): unknown {
  const key = effectiveKey(type, canonical);
  if (key && data[key] !== undefined && data[key] !== null && data[key] !== '') {
    return data[key];
  }
  if (canonical !== key && data[canonical] !== undefined) return data[canonical];
  return undefined;
}

export function pickString(
  data: Record<string, unknown>,
  type: MediaType,
  canonical: string,
): string {
  const value = pick(data, type, canonical);
  if (Array.isArray(value)) return value.filter(Boolean).join(', ');
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

export function pickArray(
  data: Record<string, unknown>,
  type: MediaType,
  canonical: string,
): string[] {
  const value = pick(data, type, canonical);
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/\s*,\s*|\s*\/\s*/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function pickNumber(
  data: Record<string, unknown>,
  type: MediaType,
  canonical: string,
): number | null {
  const value = pick(data, type, canonical);
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}
