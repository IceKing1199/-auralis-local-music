export type LibraryView =
  | "home"
  | "tracks"
  | "albums"
  | "artists"
  | "playlists"
  | "favorites"
  | "recent";

export type RepeatMode = "off" | "track" | "queue";

export interface LyricLine {
  time: number;
  text: string;
}

export type LyricsMode = "lrc" | "auto";

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year?: number;
  duration: number;
  cover?: string;
  accent: string;
  source: "blob" | "handle";
  audioBlob?: Blob;
  fileHandle?: unknown;
  fileName?: string;
  fileSize?: number;
  relativePath?: string;
  addedAt: number;
  lastPlayed?: number;
  playCount: number;
  favorite: boolean;
  lyrics?: LyricLine[];
  lyricsText?: string;
  lyricsMode?: LyricsMode;
  error?: string;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface PlayerSnapshot {
  currentTrackId?: string;
  queue: string[];
  currentTime: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
}

export interface AppSettings {
  reduceMotion: boolean;
}

export interface LocalUser {
  email: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

export interface ImportResult {
  imported: Track[];
  duplicates: number;
  unsupported: number;
  failed: Array<{ name: string; reason: string }>;
}
