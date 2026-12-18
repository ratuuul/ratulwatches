export type MediaType = 'movie' | 'series';

export interface YearInfo {
  /** First year, or null when the value could not be parsed. */
  value: number | null;
  /** End year for ranges. */
  end: number | null;
  /** Canonical display label, e.g. `2015–2022` (en dash). */
  label: string;
}

export interface MediaItem {
  id: string;
  type: MediaType;
  title: string;
  originalTitle: string;
  year: YearInfo;
  genres: string[];
  directors: string[];
  writers: string[];
  actors: string[];
  countries: string[];
  studios: string[];
  duration: number | null;
  durationLabel: string;
  onlineRating: number | null;
  personalRating: number;
  watched: boolean;
  boxOffice: { value: number | null; raw: string } | null;
  ageRating: string;
  plot: string;
  poster: string | null;
  posterRemote: boolean;
  imdbUrl: string;
  addedAt: number;
  premiered: string | null;
  premieredLabel: string | null;
  tags: string[];
  review: string;
  reviewTeaser: string;
  searchText: string;
  href: string;
  index: number;
}

export interface ClientMediaItem {
  id: string;
  index: number;
  title: string;
  type: MediaType;
  year: string;
  yearValue: number | null;
  genres: string[];
  poster: string | null;
  onlineRating: number | null;
  personalRating: number;
  watched: boolean;
  duration: number | null;
  ageRating: string;
  addedAt: number;
  href: string;
  plot: string;
  directors: string[];
  actors: string[];
}

export interface BaseView {
  name: string;
  folder: string;
  cardSize: number;
  imageFit: string;
  imageAspectRatio: number;
}

export interface SiteConfig {
  generatedAt?: string;
  source?: string;
  views: Record<MediaType, BaseView>;
}
