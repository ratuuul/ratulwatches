import type { ClientMediaItem } from '../lib/types';

/** Read the inline JSON index that BaseLayout embeds on every page. */
export function readMediaIndex(): ClientMediaItem[] {
  const node = document.getElementById('media-index');
  if (!node?.textContent) return [];
  try {
    const parsed: unknown = JSON.parse(node.textContent);
    return Array.isArray(parsed) ? (parsed as ClientMediaItem[]) : [];
  } catch {
    return [];
  }
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
