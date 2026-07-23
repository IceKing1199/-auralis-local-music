import "jsmediatags/dist/jsmediatags.min.js";
import { scopedTrackId } from "./db";
import type { NativeImportFailure, NativeMediaItem } from "./native";
import type { ImportResult, LibraryScope, Track } from "./types";

interface MediaPicture {
  data?: number[];
  format?: string;
}

interface MediaTags {
  track?: unknown;
  title?: unknown;
  artist?: unknown;
  albumartist?: unknown;
  album?: unknown;
  year?: unknown;
  genre?: unknown;
  picture?: MediaPicture;
}

interface JsMediaTagsApi {
  read(
    file: Blob,
    callbacks: {
      onSuccess(result: { tags: Record<string, unknown> }): void;
      onError(error: unknown): void;
    },
  ): void;
}

export interface ReadableFileHandle {
  kind?: "file";
  name?: string;
  getFile(): Promise<File>;
  queryPermission?(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(options: { mode: "read" }): Promise<PermissionState>;
}

export interface ReadableDirectoryHandle {
  kind?: "directory";
  name?: string;
  values(): AsyncIterableIterator<ReadableFileHandle | ReadableDirectoryHandle>;
}

const mediaExtensions = new Set([
  // Audio containers and codecs commonly exposed by desktop and mobile pickers.
  "mp3", "wav", "wave", "aac", "m4a", "m4b", "mp4a", "ogg", "oga", "opus", "flac", "weba",
  "aif", "aiff", "aifc", "alac", "amr", "3ga", "wma", "ape", "wv", "mid", "midi",
  // Video containers can be played as audio-only sources by HTMLMediaElement.
  "mp4", "m4v", "mov", "webm", "ogv", "mkv", "avi", "mpeg", "mpg", "ts", "m2ts", "3gp",
  "3g2", "wmv", "flv",
]);
const accentPalette = ["#9b72ff", "#f27a68", "#5ca7d6", "#d59a72", "#a48bc8", "#79a99a"];

function extensionOf(file: File) {
  return file.name.split(".").pop()?.toLowerCase() ?? "";
}

function stripExtension(name: string) {
  return name.replace(/\.[^.]+$/, "");
}

function folderNameOf(file: File) {
  const parts = file.webkitRelativePath.split("/").filter(Boolean);
  return parts.length > 1 ? parts.at(-2) : undefined;
}

function canBrowserAttempt(file: File) {
  if (!file.size) return false;
  const mime = file.type.toLowerCase();
  if (mime.startsWith("audio/") || mime.startsWith("video/")) return true;
  if (mediaExtensions.has(extensionOf(file))) return true;

  // Some mobile file providers expose valid media as an unknown binary file.
  // Let the browser try to read those instead of rejecting them before parsing.
  return !mime || mime === "application/octet-stream";
}

async function digestId(file: File) {
  const identity = `${file.name}:${file.size}:${file.lastModified}:${file.webkitRelativePath || ""}`;
  if (globalThis.crypto?.subtle) {
    try {
      const hash = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
      return `local:${Array.from(new Uint8Array(hash)).slice(0, 12).map((n) => n.toString(16).padStart(2, "0")).join("")}`;
    } catch {
      // Non-secure preview contexts can expose crypto without SubtleCrypto.
    }
  }

  let primary = 0x811c9dc5;
  let secondary = 0x9e3779b9;
  for (let index = 0; index < identity.length; index += 1) {
    const code = identity.charCodeAt(index);
    primary = Math.imul(primary ^ code, 0x01000193);
    secondary = Math.imul(secondary ^ code, 0x85ebca6b);
  }
  return `local:${(primary >>> 0).toString(16).padStart(8, "0")}${(secondary >>> 0).toString(16).padStart(8, "0")}`;
}

function readTags(file: File) {
  return new Promise<MediaTags>((resolve) => {
    const jsmediatags = (globalThis as typeof globalThis & { jsmediatags?: JsMediaTagsApi }).jsmediatags;
    if (!jsmediatags) {
      resolve({});
      return;
    }
    jsmediatags.read(file, {
      onSuccess: (result: { tags: Record<string, unknown> }) => resolve((result.tags ?? {}) as MediaTags),
      onError: () => resolve({}),
    });
  });
}

function pictureToDataUrl(picture?: { data?: number[]; format?: string }) {
  if (!picture?.data?.length) return undefined;
  const bytes = new Uint8Array(picture.data);
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return `data:${picture.format || "image/jpeg"};base64,${btoa(binary)}`;
}

function readDuration(file: File) {
  return new Promise<number>((resolve, reject) => {
    const audio = document.createElement("audio");
    const url = URL.createObjectURL(file);
    const cleanup = () => {
      URL.revokeObjectURL(url);
      audio.removeAttribute("src");
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("Файл не удалось прочитать"));
    }, 12_000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const value = Number.isFinite(audio.duration) ? audio.duration : 0;
      cleanup();
      resolve(value);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new Error("Формат не поддерживается этим браузером"));
    };
    audio.src = url;
  });
}

async function parseTrack(file: File, fingerprint: string, scope: LibraryScope, fileHandle?: unknown): Promise<Track> {
  const [tags, duration] = await Promise.all([readTags(file), readDuration(file)]);
  const trackNumber = tags.track ? String(tags.track).split("/")[0] : "";
  const title = String(tags.title || stripExtension(file.name)).trim();
  const artist = String(tags.artist || tags.albumartist || "Неизвестный исполнитель").trim();
  const album = String(tags.album || folderNameOf(file) || "Без альбома").trim();
  const year = Number.parseInt(String(tags.year || ""), 10);
  const paletteIndex = Number.parseInt(fingerprint.slice(-2), 16) % accentPalette.length;

  return {
    id: scopedTrackId(scope, fingerprint),
    ownerId: scope,
    fingerprint,
    title: trackNumber ? `${title}` : title,
    artist,
    album,
    genre: Array.isArray(tags.genre) ? tags.genre.join(", ") : String(tags.genre || "Без жанра"),
    year: Number.isFinite(year) ? year : undefined,
    duration,
    cover: pictureToDataUrl(tags.picture),
    accent: accentPalette[paletteIndex],
    source: fileHandle ? "handle" : "blob",
    fileHandle,
    audioBlob: fileHandle ? undefined : file,
    fileName: file.name,
    fileSize: file.size,
    relativePath: file.webkitRelativePath || undefined,
    addedAt: Date.now(),
    playCount: 0,
    favorite: false,
  };
}

export async function importMediaFiles(
  files: File[],
  existingFingerprints: Set<string>,
  scope: LibraryScope,
  handles?: Map<File, unknown>,
  onProgress?: (done: number, total: number) => void,
): Promise<ImportResult> {
  const result: ImportResult = { imported: [], duplicates: 0, unsupported: 0, failed: [] };
  let done = 0;

  for (let index = 0; index < files.length; index += 4) {
    const batch = files.slice(index, index + 4);
    const parsed = await Promise.all(
      batch.map(async (file) => {
        if (!canBrowserAttempt(file)) return { file, kind: "unsupported" as const };
        try {
          const fingerprint = await digestId(file);
          if (existingFingerprints.has(fingerprint)) return { file, kind: "duplicate" as const };
          existingFingerprints.add(fingerprint);
          try {
            const track = await parseTrack(file, fingerprint, scope, handles?.get(file));
            return { file, kind: "track" as const, track };
          } catch (error) {
            existingFingerprints.delete(fingerprint);
            throw error;
          }
        } catch (error) {
          return {
            file,
            kind: "failed" as const,
            reason: error instanceof Error ? error.message : "Повреждённый файл",
          };
        }
      }),
    );

    for (const item of parsed) {
      done += 1;
      if (item.kind === "track") result.imported.push(item.track);
      if (item.kind === "duplicate") result.duplicates += 1;
      if (item.kind === "unsupported") result.unsupported += 1;
      if (item.kind === "failed") result.failed.push({ name: item.file.name, reason: item.reason });
      onProgress?.(done, files.length);
    }
  }

  return result;
}

export function importNativeMediaItems(
  items: NativeMediaItem[],
  failures: NativeImportFailure[],
  existingFingerprints: Set<string>,
  scope: LibraryScope,
): ImportResult {
  const result: ImportResult = {
    imported: [],
    duplicates: 0,
    unsupported: 0,
    failed: failures,
  };

  for (const item of items) {
    if (existingFingerprints.has(item.fingerprint)) {
      result.duplicates += 1;
      continue;
    }
    existingFingerprints.add(item.fingerprint);
    const paletteIndex = Number.parseInt(item.fingerprint.slice(-2), 16) % accentPalette.length;
    result.imported.push({
      id: scopedTrackId(scope, item.fingerprint),
      ownerId: scope,
      fingerprint: item.fingerprint,
      title: item.title || stripExtension(item.fileName),
      artist: item.artist || "Неизвестный исполнитель",
      album: item.album || "Без альбома",
      genre: item.genre || "Без жанра",
      duration: item.duration,
      cover: item.cover,
      accent: accentPalette[Number.isFinite(paletteIndex) ? paletteIndex : 0],
      source: "native",
      nativeUri: item.uri,
      fileName: item.fileName,
      fileSize: item.fileSize,
      addedAt: Date.now(),
      playCount: 0,
      favorite: false,
    });
  }

  return result;
}

export async function collectDirectoryFiles(directoryHandle: ReadableDirectoryHandle) {
  const files: File[] = [];
  const handles = new Map<File, unknown>();

  async function walk(handle: ReadableDirectoryHandle, path: string) {
    for await (const entry of handle.values()) {
      if (entry.kind === "file") {
        const original = await (entry as ReadableFileHandle).getFile();
        const relativePath = [path, original.name].filter(Boolean).join("/");
        const file = new File([original], original.name, { type: original.type, lastModified: original.lastModified });
        Object.defineProperty(file, "webkitRelativePath", { configurable: true, value: relativePath });
        files.push(file);
        handles.set(file, entry);
      } else if (entry.kind === "directory") {
        const directory = entry as ReadableDirectoryHandle;
        await walk(directory, [path, directory.name].filter(Boolean).join("/"));
      }
    }
  }

  await walk(directoryHandle, directoryHandle.name ?? "");
  return { files, handles };
}

export function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${Math.floor(seconds % 60).toString().padStart(2, "0")}`;
}

export function formatBytes(bytes: number) {
  if (bytes === 0) return "0 Б";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} ГБ`;
}
