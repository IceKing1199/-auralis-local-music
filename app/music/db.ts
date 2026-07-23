import { openDB, type DBSchema } from "idb";
import type { AppSettings, LibraryScope, LocalUser, PlayerSnapshot, Playlist, Track } from "./types";

interface AuralisDB extends DBSchema {
  tracks: {
    key: string;
    value: Track;
  };
  playlists: {
    key: string;
    value: Playlist;
  };
  kv: {
    key: string;
    value: unknown;
  };
  users: {
    key: string;
    value: LocalUser;
  };
}

const AURALIS_DB_NAME = "auralis-library";
const AURALIS_DB_VERSION = 1;

const dbPromise = typeof window === "undefined"
  ? null
  : openDB<AuralisDB>(AURALIS_DB_NAME, AURALIS_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("tracks")) {
          db.createObjectStore("tracks", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("playlists")) {
          db.createObjectStore("playlists", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("kv")) {
          db.createObjectStore("kv");
        }
        if (!db.objectStoreNames.contains("users")) {
          db.createObjectStore("users", { keyPath: "email" });
        }
      },
    });

async function getDb() {
  if (!dbPromise) throw new Error("IndexedDB недоступна");
  return dbPromise;
}

export const GUEST_SCOPE = "guest";

export function libraryScopeFor(email?: string): LibraryScope {
  return email ? `account:${email.trim().toLowerCase()}` : GUEST_SCOPE;
}

export function scopedTrackId(scope: LibraryScope, fingerprint: string) {
  return `track:${encodeURIComponent(scope)}:${fingerprint}`;
}

function scopedKey(key: "player" | "settings", scope: LibraryScope) {
  return `${key}:${scope}`;
}

export async function migrateLegacyLibrary(scope: LibraryScope) {
  const db = await getDb();
  const [tracks, playlists, legacyPlayer, currentPlayer, legacySettings, currentSettings] = await Promise.all([
    db.getAll("tracks"),
    db.getAll("playlists"),
    db.get("kv", "player") as Promise<PlayerSnapshot | undefined>,
    db.get("kv", scopedKey("player", scope)) as Promise<PlayerSnapshot | undefined>,
    db.get("kv", "settings") as Promise<AppSettings | undefined>,
    db.get("kv", scopedKey("settings", scope)) as Promise<AppSettings | undefined>,
  ]);

  const unownedTracks = tracks.filter((track) => !track.ownerId);
  const unownedPlaylists = playlists.filter((playlist) => !playlist.ownerId);
  if (unownedTracks.length || unownedPlaylists.length) {
    const tx = db.transaction(["tracks", "playlists"], "readwrite");
    await Promise.all([
      ...unownedTracks.map((track) => tx.objectStore("tracks").put({
        ...track,
        ownerId: scope,
        fingerprint: track.fingerprint ?? track.id,
      })),
      ...unownedPlaylists.map((playlist) => tx.objectStore("playlists").put({ ...playlist, ownerId: scope })),
      tx.done,
    ]);
  }

  const kvTx = db.transaction("kv", "readwrite");
  await Promise.all([
    legacyPlayer && !currentPlayer ? kvTx.store.put(legacyPlayer, scopedKey("player", scope)) : Promise.resolve(),
    legacySettings && !currentSettings ? kvTx.store.put(legacySettings, scopedKey("settings", scope)) : Promise.resolve(),
    legacyPlayer ? kvTx.store.delete("player") : Promise.resolve(),
    legacySettings ? kvTx.store.delete("settings") : Promise.resolve(),
    kvTx.done,
  ]);
}

export async function moveLibraryScope(from: LibraryScope, to: LibraryScope) {
  if (from === to) return;
  const db = await getDb();
  const [tracks, playlists, fromPlayer, toPlayer, fromSettings, toSettings] = await Promise.all([
    db.getAll("tracks"),
    db.getAll("playlists"),
    db.get("kv", scopedKey("player", from)) as Promise<PlayerSnapshot | undefined>,
    db.get("kv", scopedKey("player", to)) as Promise<PlayerSnapshot | undefined>,
    db.get("kv", scopedKey("settings", from)) as Promise<AppSettings | undefined>,
    db.get("kv", scopedKey("settings", to)) as Promise<AppSettings | undefined>,
  ]);
  const sourceTracks = tracks.filter((track) => track.ownerId === from);
  const sourcePlaylists = playlists.filter((playlist) => playlist.ownerId === from);
  const libraryTx = db.transaction(["tracks", "playlists"], "readwrite");
  await Promise.all([
    ...sourceTracks.map((track) => libraryTx.objectStore("tracks").put({ ...track, ownerId: to })),
    ...sourcePlaylists.map((playlist) => libraryTx.objectStore("playlists").put({ ...playlist, ownerId: to })),
    libraryTx.done,
  ]);
  const kvTx = db.transaction("kv", "readwrite");
  await Promise.all([
    fromPlayer && !toPlayer ? kvTx.store.put(fromPlayer, scopedKey("player", to)) : Promise.resolve(),
    fromSettings && !toSettings ? kvTx.store.put(fromSettings, scopedKey("settings", to)) : Promise.resolve(),
    kvTx.store.delete(scopedKey("player", from)),
    kvTx.store.delete(scopedKey("settings", from)),
    kvTx.done,
  ]);
}

export async function loadTracks(scope: LibraryScope) {
  return (await getDb()).getAll("tracks").then((tracks) => tracks.filter((track) => track.ownerId === scope));
}

export async function saveTracks(tracks: Track[], scope: LibraryScope) {
  const db = await getDb();
  const tx = db.transaction("tracks", "readwrite");
  await Promise.all([...tracks.map((track) => tx.store.put({ ...track, ownerId: scope })), tx.done]);
}

export async function deleteTrack(id: string, scope: LibraryScope) {
  const db = await getDb();
  const track = await db.get("tracks", id);
  if (track?.ownerId === scope) await db.delete("tracks", id);
}

export async function clearUserTracks(scope: LibraryScope) {
  const db = await getDb();
  const tracks = await db.getAll("tracks");
  const tx = db.transaction("tracks", "readwrite");
  await Promise.all([
    ...tracks.filter((track) => track.ownerId === scope).map((track) => tx.store.delete(track.id)),
    tx.done,
  ]);
}

export async function loadPlaylists(scope: LibraryScope) {
  return (await getDb()).getAll("playlists").then((playlists) => playlists.filter((playlist) => playlist.ownerId === scope));
}

export async function savePlaylist(playlist: Playlist, scope: LibraryScope) {
  return (await getDb()).put("playlists", { ...playlist, ownerId: scope });
}

export async function deletePlaylistRecord(id: string, scope: LibraryScope) {
  const db = await getDb();
  const playlist = await db.get("playlists", id);
  if (playlist?.ownerId === scope) await db.delete("playlists", id);
}

export async function loadPlayerSnapshot(scope: LibraryScope) {
  return (await getDb()).get("kv", scopedKey("player", scope)) as Promise<PlayerSnapshot | undefined>;
}

export async function savePlayerSnapshot(snapshot: PlayerSnapshot, scope: LibraryScope) {
  return (await getDb()).put("kv", snapshot, scopedKey("player", scope));
}

export async function loadSettings(scope: LibraryScope) {
  return (await getDb()).get("kv", scopedKey("settings", scope)) as Promise<AppSettings | undefined>;
}

export async function saveSettings(settings: AppSettings, scope: LibraryScope) {
  return (await getDb()).put("kv", settings, scopedKey("settings", scope));
}

export async function getSessionEmail() {
  return (await getDb()).get("kv", "sessionEmail") as Promise<string | undefined>;
}

export async function setSessionEmail(email?: string) {
  const db = await getDb();
  if (email) return db.put("kv", email, "sessionEmail");
  return db.delete("kv", "sessionEmail");
}

export async function getUser(email: string) {
  return (await getDb()).get("users", email.toLowerCase());
}

export async function saveUser(user: LocalUser) {
  return (await getDb()).put("users", user);
}

export async function resetLocalData(scope: LibraryScope) {
  const db = await getDb();
  const [tracks, playlists] = await Promise.all([db.getAll("tracks"), db.getAll("playlists")]);
  const tx = db.transaction(["tracks", "playlists", "kv"], "readwrite");
  await Promise.all([
    ...tracks.filter((track) => track.ownerId === scope).map((track) => tx.objectStore("tracks").delete(track.id)),
    ...playlists.filter((playlist) => playlist.ownerId === scope).map((playlist) => tx.objectStore("playlists").delete(playlist.id)),
    tx.objectStore("kv").delete(scopedKey("player", scope)),
    tx.objectStore("kv").delete(scopedKey("settings", scope)),
    tx.done,
  ]);
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

export async function createPasswordRecord(email: string, password: string): Promise<LocalUser> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const passwordHash = await hashPassword(password, bytesToBase64(salt));
  return {
    email: email.trim().toLowerCase(),
    salt: bytesToBase64(salt),
    passwordHash,
    createdAt: Date.now(),
  };
}

export async function hashPassword(password: string, saltBase64: string) {
  const saltBinary = atob(saltBase64);
  const salt = Uint8Array.from(saltBinary, (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 120_000, hash: "SHA-256" },
    key,
    256,
  );
  return bytesToBase64(new Uint8Array(derived));
}
