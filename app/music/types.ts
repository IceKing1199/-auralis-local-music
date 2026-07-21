export type LibraryView =
  | "home"
  | "tracks"
  | "albums"
  | "artists"
  | "playlists"
  | "favorites"
  | "recent";

export type RepeatMode = "off" | "track" | "queue";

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
  source: "demo" | "blob" | "handle";
  src?: string;
  audioBlob?: Blob;
  fileHandle?: unknown;
  fileName?: string;
  fileSize?: number;
  relativePath?: string;
  addedAt: number;
  lastPlayed?: number;
  playCount: number;
  favorite: boolean;
  error?: string;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
  demo?: boolean;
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
  hideDemo: boolean;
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
