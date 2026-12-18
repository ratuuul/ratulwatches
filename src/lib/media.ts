import type { ClientMediaItem, MediaItem, MediaType } from './types';
import { parseYear } from './years';
import { formatDate, parseDate } from './dates';
import { excerpt, formatDuration, parseDuration, parseMoney, stripMarkdown } from './format';
import { pick, pickArray, pickNumber, pickString } from './property-map';
import { manifestItemFor, resolvePoster } from './poster';

export interface RawMediaEntry {
  id: string;
  data: Record<string, unknown>;
  body?: string;
  filePath?: string;
}

function asBoolean(value: unknown): boolean {
  return value === true || String(value).toLowerCase() === 'true';
}

function resolveType(data: Record<string, unknown>, manifestType?: MediaType): MediaType {
  const raw = String(data.type ?? '').toLowerCase();
  if (raw === 'series' || raw === 'tv' || raw === 'show') return 'series';
  if (raw === 'movie' || raw === 'film') return 'movie';
  return manifestType ?? 'movie';
}

export function normalizeMedia(entry: RawMediaEntry, index = 0): MediaItem {
  const data = (entry.data ?? {}) as Record<string, unknown>;
  const manifestItem = manifestItemFor(String(data.id ?? entry.id), entry.filePath);
  const type = resolveType(data, manifestItem?.type);

  const id = String(data.id ?? entry.id ?? manifestItem?.id ?? '');
  const title =
    pickString(data, type, 'title') ||
    manifestItem?.title ||
    String(entry.id ?? 'Untitled');

  const year = parseYear(pick(data, type, 'year') ?? manifestItem?.year ?? '');
  const image = pick(data, type, 'image');
  const { poster, remote } = resolvePoster(image, manifestItem);

  const rawBody = String(entry.body ?? '').replace(/^\s+/, '').trimEnd();
  const teaser = excerpt(stripMarkdown(rawBody), 220);

  const premiereRaw =
    type === 'series'
      ? (pick(data, type, 'airedFrom') ?? pick(data, type, 'premiere'))
      : (pick(data, type, 'premiere') ?? pick(data, type, 'airedFrom'));
  const premieredDate = parseDate(premiereRaw);

  const boxOfficeRaw = pickString(data, type, 'boxOffice');
  const boxOfficeValue = parseMoney(boxOfficeRaw);

  const duration = parseDuration(pick(data, type, 'duration'));
  const onlineRating = pickNumber(data, type, 'onlineRating');
  const personalRating = pickNumber(data, type, 'personalRating') ?? 0;
  const watched = asBoolean(pick(data, type, 'watched'));

  const genres = pickArray(data, type, 'genres');
  const directors = pickArray(data, type, 'director');
  const writers = pickArray(data, type, 'writer');
  const actors = pickArray(data, type, 'actors');
  const countries = pickArray(data, type, 'country');
  const studios = pickArray(data, type, 'studio');
  const tags = pickArray(data, type, 'tags');
  const ageRating = pickString(data, type, 'ageRating');
  const plot = pickString(data, type, 'plot');
  const originalTitle = pickString(data, type, 'englishTitle') || title;
  const imdbUrl =
    pickString(data, type, 'url') ||
    (id.startsWith('tt') ? `https://www.imdb.com/title/${id}/` : '');

  const searchText = [
    title,
    originalTitle,
    year.label,
    type,
    ...genres,
    ...directors,
    ...writers,
    ...actors,
    plot,
  ]
    .join(' ')
    .toLowerCase();

  return {
    id,
    type,
    title,
    originalTitle,
    year,
    genres,
    directors,
    writers,
    actors,
    countries,
    studios,
    duration,
    durationLabel: formatDuration(duration),
    onlineRating,
    personalRating,
    watched,
    boxOffice: boxOfficeRaw
      ? { value: boxOfficeValue, raw: boxOfficeRaw }
      : null,
    ageRating,
    plot,
    poster,
    posterRemote: remote,
    imdbUrl,
    addedAt: manifestItem?.mtimeMs ?? 0,
    premiered: premieredDate ? premieredDate.toISOString() : null,
    premieredLabel: formatDate(premieredDate, 'long'),
    tags,
    review: rawBody,
    reviewTeaser: teaser,
    searchText,
    href: `/title/${id}/`,
    index,
  };
}

export function toClientItem(item: MediaItem): ClientMediaItem {
  return {
    id: item.id,
    index: item.index,
    title: item.title,
    type: item.type,
    year: item.year.label,
    yearValue: item.year.value,
    genres: item.genres,
    poster: item.poster,
    onlineRating: item.onlineRating,
    personalRating: item.personalRating,
    watched: item.watched,
    duration: item.duration,
    ageRating: item.ageRating,
    addedAt: item.addedAt,
    href: item.href,
    plot: item.plot,
    directors: item.directors,
    actors: item.actors,
  };
}

export function sortByRecent(a: MediaItem, b: MediaItem): number {
  return b.addedAt - a.addedAt;
}

export function sortByRating(a: MediaItem, b: MediaItem): number {
  return (b.onlineRating ?? 0) - (a.onlineRating ?? 0);
}

export function sortByPersonal(a: MediaItem, b: MediaItem): number {
  return b.personalRating - a.personalRating || sortByRating(a, b);
}

export function sortByYear(a: MediaItem, b: MediaItem): number {
  return (b.year.value ?? 0) - (a.year.value ?? 0);
}

export function sortByOldest(a: MediaItem, b: MediaItem): number {
  return (a.year.value ?? 9999) - (b.year.value ?? 9999);
}

export function sortByTitle(a: MediaItem, b: MediaItem): number {
  return a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
}

export function topRated(items: MediaItem[], limit = 5): MediaItem[] {
  return [...items]
    .sort(
      (a, b) =>
        b.personalRating - a.personalRating ||
        (b.onlineRating ?? 0) - (a.onlineRating ?? 0),
    )
    .slice(0, limit);
}

export function allGenres(items: MediaItem[]): string[] {
  return [...new Set(items.flatMap((item) => item.genres))].sort((a, b) =>
    a.localeCompare(b, 'en'),
  );
}
