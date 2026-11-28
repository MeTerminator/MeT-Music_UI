import type { PlaybackResponse } from "../api/contracts";
import type { SongUrlParams } from "../api/song";

export interface LocalLibraryRequest extends SongUrlParams, PlaybackResponse {
  prefer_local_quality: boolean;
}

export interface LocalLibraryQuality {
  level?: string;
  label?: string;
  format?: string;
}

export interface LocalLibraryHit {
  use_local: true;
  url: string;
  quality?: LocalLibraryQuality;
}

export type LocalLibraryResponse = { use_local: false } | LocalLibraryHit;

export type LocalLibraryLookup = (
  params: SongUrlParams,
  response: PlaybackResponse,
  signal: AbortSignal,
) => Promise<LocalLibraryHit | null>;
