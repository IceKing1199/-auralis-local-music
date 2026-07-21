import { openDB, type DBSchema } from "idb";
import type { AppSettings, LocalUser, PlayerSnapshot, Playlist, Track } from "./types";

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

const dbPromise = typeof window === "undefined"
  ? null
  : openDB<AuralisDB>("auralis-library", 1, {
      upgrade(db) {
        db.createObjectStore("tracks", { keyPath: "id" });
        db.createObjectStore("playlists", { keyPath: "id" });
        db.createObjectStore("kv");
        db.createObjectStore("users", { keyPath: "email" });
      },
    });

async function getDb() {
  if (!dbPromise) throw new Error("IndexedDB недоступна");
  return dbPromise;
}

export async function loadTracks() {
  return (await getDb()).getAll("tracks");
}

export async function saveTracks(tracks: Track[]) {
  const db = await getDb();
  const tx = db.transaction("tracks", "readwrite");
  await Promise.all([...tracks.map((track) => tx.store.put(track)), tx.done]);
}

export async function deleteTrack(id: string) {
  return (await getDb()).delete("tracks", id);
}

export async function clearUserTracks() {
  return (await getDb()).clear("tracks");
}

export async function loadPlaylists() {
  return (await getDb()).getAll("playlists");
}

export async function savePlaylist(playlist: Playlist) {
  return (await getDb()).put("playlists", playlist);
}

export async function deletePlaylistRecord(id: string) {
  return (await getDb()).delete("playlists", id);
}

export async function loadPlayerSnapshot() {
  return (await getDb()).get("kv", "player") as Promise<PlayerSnapshot | undefined>;
}

export async function savePlayerSnapshot(snapshot: PlayerSnapshot) {
  return (await getDb()).put("kv", snapshot, "player");
}

export async function loadSettings() {
  return (await getDb()).get("kv", "settings") as Promise<AppSettings | undefined>;
}

export async function saveSettings(settings: AppSettings) {
  return (await getDb()).put("kv", settings, "settings");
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

export async function resetLocalData() {
  const db = await getDb();
  const tx = db.transaction(["tracks", "playlists", "kv"], "readwrite");
  await Promise.all([
    tx.objectStore("tracks").clear(),
    tx.objectStore("playlists").clear(),
    tx.objectStore("kv").clear(),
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
