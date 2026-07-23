"use client";

import {
  ArrowLeft,
  CaretDown,
  Check,
  CheckCircle,
  ClockCounterClockwise,
  CloudSlash,
  FileAudio,
  FileText,
  FloppyDisk,
  FolderOpen,
  GearSix,
  HardDrives,
  Heart,
  House,
  ImageSquare,
  ListBullets,
  LockKey,
  MagnifyingGlass,
  MagicWand,
  MicrophoneStage,
  MusicNotes,
  Pause,
  PencilSimple,
  Play,
  Playlist as PlaylistIcon,
  Plus,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash,
  UploadSimple,
  UserCircle,
  UsersThree,
  VinylRecord,
  WarningCircle,
  Waveform,
  X,
} from "@phosphor-icons/react";
import type { FormEvent, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GUEST_SCOPE,
  createPasswordRecord,
  deletePlaylistRecord,
  deleteTrack,
  getSessionEmail,
  getUser,
  hashPassword,
  libraryScopeFor,
  loadPlayerSnapshot,
  loadPlaylists,
  loadSettings,
  loadTracks,
  migrateLegacyLibrary,
  moveLibraryScope,
  resetLocalData,
  savePlayerSnapshot,
  savePlaylist,
  saveSettings,
  saveTracks,
  saveUser,
  setSessionEmail,
} from "../music/db";
import {
  collectDirectoryFiles,
  formatBytes,
  formatDuration,
  importMediaFiles,
  importNativeMediaItems,
} from "../music/importer";
import type { ReadableDirectoryHandle, ReadableFileHandle } from "../music/importer";
import {
  deleteNativeMedia,
  isNativeIOS,
  pickNativeMedia,
} from "../music/native";
import { prepareCover } from "../music/artwork";
import { lyricsPreview, parseLyrics } from "../music/lyrics";
import type { AppSettings, ImportResult, LibraryView, PlayerSnapshot, Playlist, Track } from "../music/types";
import { useAuralisPlayer } from "../music/useAuralisPlayer";
import { Artwork } from "./Artwork";
import { KaraokeScreen } from "./KaraokeScreen";
import { PlayerBar } from "./PlayerBar";
import { QueuePanel } from "./QueuePanel";
import { TrackList } from "./TrackList";

const defaultSettings: AppSettings = { reduceMotion: false };

interface InitialData {
  tracks: Track[];
  playlists: Playlist[];
  snapshot?: PlayerSnapshot;
  settings: AppSettings;
  sessionEmail?: string;
}

interface AlbumGroup {
  key: string;
  name: string;
  artist: string;
  cover?: string;
  kind: "album" | "folder";
  tracks: Track[];
}

interface TrackMediaEdits {
  cover?: string;
  lyrics?: Track["lyrics"];
  lyricsText?: string;
  lyricsMode?: Track["lyricsMode"];
}

type DeleteTarget =
  | { kind: "track"; track: Track }
  | { kind: "album"; album: AlbumGroup }
  | { kind: "playlist"; playlist: Playlist };

interface PickerWindow extends Window {
  showOpenFilePicker?: (options: unknown) => Promise<ReadableFileHandle[]>;
  showDirectoryPicker?: (options: unknown) => Promise<ReadableDirectoryHandle>;
}

const folderInputAttributes: Record<string, string> = { webkitdirectory: "" };
const mediaInputAccept = [
  "audio/*",
  "video/*",
  ".mp3", ".wav", ".wave", ".aac", ".m4a", ".m4b", ".ogg", ".oga", ".opus", ".flac",
  ".weba", ".aif", ".aiff", ".alac", ".amr", ".wma", ".ape", ".wv", ".mid", ".midi",
  ".mp4", ".m4v", ".mov", ".webm", ".ogv", ".mkv", ".avi", ".mpeg", ".mpg", ".ts",
  ".m2ts", ".3gp", ".3g2", ".wmv", ".flv",
].join(",");

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 6) return "Доброй ночи";
  if (hour < 12) return "Доброе утро";
  if (hour < 18) return "Добрый день";
  return "Добрый вечер";
}

function normalizeSearch(value: string) {
  return value.trim().toLocaleLowerCase("ru-RU");
}

function newLocalId(prefix: string) {
  const randomPart = typeof crypto !== "undefined" && crypto.getRandomValues
    ? Array.from(crypto.getRandomValues(new Uint8Array(10))).map((value) => value.toString(16).padStart(2, "0")).join("")
    : Math.random().toString(36).slice(2);
  return `${prefix}:${Date.now().toString(36)}-${randomPart}`;
}

function trackMatches(track: Track, search: string) {
  if (!search) return true;
  return [track.title, track.artist, track.album, track.genre, track.year]
    .join(" ")
    .toLocaleLowerCase("ru-RU")
    .includes(search);
}

function collectionLabel(count: number, one: string, few: string, many: string) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} ${few}`;
  return `${count} ${many}`;
}

async function colorFromArtwork(src?: string) {
  if (!src) return undefined;
  return new Promise<string | undefined>((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return resolve(undefined);
        context.drawImage(image, 0, 0, 24, 24);
        const pixels = context.getImageData(0, 0, 24, 24).data;
        let red = 0;
        let green = 0;
        let blue = 0;
        let weight = 0;
        for (let index = 0; index < pixels.length; index += 16) {
          const r = pixels[index];
          const g = pixels[index + 1];
          const b = pixels[index + 2];
          const brightness = (r + g + b) / 3;
          const saturation = Math.max(r, g, b) - Math.min(r, g, b);
          if (brightness < 26 || brightness > 235) continue;
          const sampleWeight = 1 + saturation / 80;
          red += r * sampleWeight;
          green += g * sampleWeight;
          blue += b * sampleWeight;
          weight += sampleWeight;
        }
        if (!weight) return resolve(undefined);
        const lift = (value: number) => Math.round(Math.max(86, Math.min(226, value / weight)));
        resolve(`rgb(${lift(red)}, ${lift(green)}, ${lift(blue)})`);
      } catch {
        resolve(undefined);
      }
    };
    image.onerror = () => resolve(undefined);
    image.src = src;
  });
}

export default function AuralisApp() {
  const [initialData, setInitialData] = useState<InitialData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadInitialData = async () => {
      const sessionEmail = await getSessionEmail();
      const scope = libraryScopeFor(sessionEmail);
      await migrateLegacyLibrary(scope);
      const [tracks, playlists, snapshot, settings] = await Promise.all([
        loadTracks(scope),
        loadPlaylists(scope),
        loadPlayerSnapshot(scope),
        loadSettings(scope),
      ]);
      const legacyPlaylists = playlists.filter((playlist) => playlist.id.startsWith("demo:"));
      const cleanedPlaylists = playlists
        .filter((playlist) => !playlist.id.startsWith("demo:"))
        .map((playlist) => ({ ...playlist, trackIds: playlist.trackIds.filter((id) => !id.startsWith("demo:")) }));
      const changedPlaylists = cleanedPlaylists.filter((playlist) => {
        const original = playlists.find((item) => item.id === playlist.id);
        return original?.trackIds.length !== playlist.trackIds.length;
      });
      void Promise.all([
        ...legacyPlaylists.map((playlist) => deletePlaylistRecord(playlist.id, scope)),
        ...changedPlaylists.map((playlist) => savePlaylist(playlist, scope)),
      ]);
      if (active) {
        setInitialData({
          tracks,
          playlists: cleanedPlaylists,
          snapshot,
          settings: { reduceMotion: settings?.reduceMotion ?? defaultSettings.reduceMotion },
          sessionEmail,
        });
      }
    };
    void loadInitialData().catch(() => active && setLoadError("Локальное хранилище недоступно. Проверьте настройки приватности браузера."));
    if (!isNativeIOS && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, []);

  if (loadError) {
    return (
      <main className="fatal-state">
        <WarningCircle weight="duotone" />
        <h1>Auralis не может открыть медиатеку</h1>
        <p>{loadError}</p>
        <button className="button button--primary" type="button" onClick={() => location.reload()}>Попробовать снова</button>
      </main>
    );
  }

  if (!initialData) {
    return (
      <main className="app-loader" aria-label="Загрузка Auralis">
        <Waveform weight="duotone" />
        <span>Auralis</span>
        <i />
      </main>
    );
  }

  return <LoadedAuralis initial={initialData} />;
}

function LoadedAuralis({ initial }: { initial: InitialData }) {
  const libraryScope = libraryScopeFor(initial.sessionEmail);
  const [userTracks, setUserTracks] = useState(initial.tracks);
  const [userPlaylists, setUserPlaylists] = useState(initial.playlists);
  const [settings, setSettingsState] = useState(initial.settings);
  const [sessionEmail, setSessionEmailState] = useState(initial.sessionEmail);
  const [view, setView] = useState<LibraryView>("home");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("added-desc");
  const [genre, setGenre] = useState("all");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [importReport, setImportReport] = useState<ImportResult | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showNowPlaying, setShowNowPlaying] = useState(false);
  const [showKaraoke, setShowKaraoke] = useState(false);
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [playlistDialog, setPlaylistDialog] = useState<{ mode: "create" | "rename"; playlist?: Playlist } | null>(null);
  const [playlistTarget, setPlaylistTarget] = useState<Track | null>(null);
  const [trackEditor, setTrackEditor] = useState<Track | null>(null);
  const [albumCoverTarget, setAlbumCoverTarget] = useState<AlbumGroup | null>(null);
  const [dynamicAccent, setDynamicAccent] = useState("#9b72ff");
  const [storageUsage, setStorageUsage] = useState({ usage: 0, quota: 0, persistent: false });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const audioRef = useRef<HTMLAudioElement>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const tracks = userTracks;
  const playlists = userPlaylists;

  const persistSnapshot = useCallback((snapshot: PlayerSnapshot) => {
    void savePlayerSnapshot(snapshot, libraryScope);
  }, [libraryScope]);

  const markPlayed = useCallback((trackId: string) => {
    const timestamp = Date.now();
    setUserTracks((current) => {
      const updated = current.map((track) => track.id === trackId
        ? { ...track, lastPlayed: timestamp, playCount: track.playCount + 1 }
        : track);
      const changed = updated.find((track) => track.id === trackId);
      if (changed) void saveTracks([changed], libraryScope);
      return updated;
    });
  }, [libraryScope]);

  const player = useAuralisPlayer({
    tracks,
    audioRef,
    initialSnapshot: initial.snapshot,
    onSnapshot: persistSnapshot,
    onTrackPlayed: markPlayed,
    onError: notify,
  });

  useEffect(() => {
    let active = true;
    void colorFromArtwork(player.currentTrack?.cover).then((color) => {
      if (active) setDynamicAccent(color ?? player.currentTrack?.accent ?? "#9b72ff");
    });
    return () => {
      active = false;
    };
  }, [player.currentTrack?.cover, player.currentTrack?.accent]);

  const refreshStorage = useCallback(async () => {
    const estimate = await navigator.storage?.estimate?.();
    const persistent = await navigator.storage?.persisted?.();
    setStorageUsage({ usage: estimate?.usage ?? 0, quota: estimate?.quota ?? 0, persistent: Boolean(persistent) });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([navigator.storage?.estimate?.(), navigator.storage?.persisted?.()]).then(([estimate, persistent]) => {
      if (active) setStorageUsage({ usage: estimate?.usage ?? 0, quota: estimate?.quota ?? 0, persistent: Boolean(persistent) });
    });
    return () => {
      active = false;
    };
  }, [userTracks.length]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select") || target?.isContentEditable) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.code === "Space") {
        event.preventDefault();
        player.togglePlay();
      } else if (event.key === "ArrowRight") {
        player.seek(player.currentTime + 10);
      } else if (event.key === "ArrowLeft") {
        player.seek(player.currentTime - 10);
      } else if (event.key.toLowerCase() === "m") {
        player.toggleMute();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [player]);

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = settings.reduceMotion ? "true" : "false";
  }, [settings.reduceMotion]);

  const updateSettings = useCallback((next: AppSettings) => {
    setSettingsState(next);
    void saveSettings(next, libraryScope);
  }, [libraryScope]);

  const processFiles = useCallback(async (files: File[], handles?: Map<File, unknown>) => {
    if (!files.length) return;
    setImportMenuOpen(false);
    setImportProgress({ done: 0, total: files.length });
    const existing = new Set(userTracks.map((track) => track.fingerprint ?? track.id));
    try {
      const result = await importMediaFiles(files, existing, libraryScope, handles, (done, total) => setImportProgress({ done, total }));
      if (result.imported.length) {
        await saveTracks(result.imported, libraryScope);
        setUserTracks((current) => [...result.imported, ...current]);
        notify(collectionLabel(result.imported.length, "трек добавлен", "трека добавлено", "треков добавлено"));
      }
      if (result.failed.length || result.unsupported || result.duplicates) setImportReport(result);
      if (!result.imported.length && !result.failed.length && result.duplicates) notify("Эти треки уже есть в медиатеке");
    } catch {
      notify("Импорт не завершён. Попробуйте выбрать файлы снова.");
    } finally {
      setImportProgress(null);
      void refreshStorage();
    }
  }, [libraryScope, notify, refreshStorage, userTracks]);

  const pickFiles = useCallback(async () => {
    try {
      if (isNativeIOS) {
        setImportMenuOpen(false);
        const response = await pickNativeMedia(libraryScope);
        if (!response.items.length && !response.failed.length) return;
        const existing = new Set(userTracks.map((track) => track.fingerprint ?? track.id));
        const result = importNativeMediaItems(
          response.items,
          response.failed,
          existing,
          libraryScope,
        );
        if (result.imported.length) {
          await saveTracks(result.imported, libraryScope);
          setUserTracks((current) => [...result.imported, ...current]);
          notify(collectionLabel(result.imported.length, "трек добавлен", "трека добавлено", "треков добавлено"));
        }
        if (result.failed.length || result.duplicates) setImportReport(result);
        if (!result.imported.length && !result.failed.length && result.duplicates) {
          notify("Эти треки уже есть в медиатеке");
        }
        void refreshStorage();
      } else if ("showOpenFilePicker" in window) {
        const picker = window as PickerWindow;
        const handles = await picker.showOpenFilePicker!({
          multiple: true,
          excludeAcceptAllOption: false,
          types: [
            { description: "Аудиофайлы", accept: { "audio/*": [".mp3", ".wav", ".aac", ".m4a", ".ogg", ".oga", ".opus", ".flac", ".weba"] } },
            { description: "Видеофайлы", accept: { "video/*": [".mp4", ".m4v", ".mov", ".webm", ".ogv", ".mkv", ".avi", ".mpeg", ".mpg", ".3gp"] } },
          ],
        });
        const files = await Promise.all(handles.map((handle) => handle.getFile()));
        const map = new Map<File, unknown>();
        files.forEach((file, index) => map.set(file, handles[index]));
        await processFiles(files, map);
      } else {
        fileInputRef.current?.click();
      }
    } catch (error) {
      if ((error as DOMException)?.name !== "AbortError") notify("Не удалось открыть файловый диалог");
    }
  }, [libraryScope, notify, processFiles, refreshStorage, userTracks]);

  const pickFolder = useCallback(async () => {
    try {
      if (isNativeIOS) {
        notify("На iPhone выберите один или несколько файлов из нужной папки");
        await pickFiles();
      } else if ("showDirectoryPicker" in window) {
        const directory = await (window as PickerWindow).showDirectoryPicker!({ mode: "read" });
        const collected = await collectDirectoryFiles(directory);
        await processFiles(collected.files, collected.handles);
      } else {
        folderInputRef.current?.click();
      }
    } catch (error) {
      if ((error as DOMException)?.name !== "AbortError") notify("Доступ к папке не получен");
    }
  }, [notify, pickFiles, processFiles]);

  const toggleFavorite = useCallback((trackId: string) => {
    setUserTracks((current) => {
      const updated = current.map((track) => track.id === trackId ? { ...track, favorite: !track.favorite } : track);
      const changed = updated.find((track) => track.id === trackId);
      if (changed) void saveTracks([changed], libraryScope);
      return updated;
    });
  }, [libraryScope]);

  const saveTrackMedia = useCallback((trackId: string, edits: TrackMediaEdits) => {
    setUserTracks((current) => {
      const updated = current.map((track) => track.id === trackId ? { ...track, ...edits } : track);
      const changed = updated.find((track) => track.id === trackId);
      if (changed) void saveTracks([changed], libraryScope);
      return updated;
    });
    setTrackEditor(null);
    notify("Обложка и текст сохранены");
  }, [libraryScope, notify]);

  const saveAlbumCover = useCallback((album: AlbumGroup, cover?: string) => {
    const ids = new Set(album.tracks.map((track) => track.id));
    setUserTracks((current) => {
      const updatedTracks = current.filter((track) => ids.has(track.id)).map((track) => ({ ...track, cover }));
      if (updatedTracks.length) void saveTracks(updatedTracks, libraryScope);
      return current.map((track) => ids.has(track.id) ? { ...track, cover } : track);
    });
    setAlbumCoverTarget(null);
    notify(`${album.kind === "folder" ? "Обложка папки" : "Обложка альбома"} сохранена`);
  }, [libraryScope, notify]);

  const removeTracksFromLibrary = useCallback((tracksToRemove: Track[], successMessage: string) => {
    const ids = new Set(tracksToRemove.map((track) => track.id));
    if (!ids.size) return;
    setUserTracks((current) => current.filter((item) => !ids.has(item.id)));
    setUserPlaylists((current) => current.map((playlist) => {
      if (!playlist.trackIds.some((id) => ids.has(id))) return playlist;
      const updated = { ...playlist, trackIds: playlist.trackIds.filter((id) => !ids.has(id)), updatedAt: Date.now() };
      void savePlaylist(updated, libraryScope);
      return updated;
    }));
    player.setQueue(player.queue.filter((id) => !ids.has(id)));
    setPlaylistTarget((current) => current && ids.has(current.id) ? null : current);
    void Promise.all(tracksToRemove.flatMap((track) => [
      deleteTrack(track.id, libraryScope),
      deleteNativeMedia(track.nativeUri),
    ])).then(refreshStorage);
    notify(successMessage);
  }, [libraryScope, notify, player, refreshStorage]);

  const removeTrack = useCallback((track: Track) => {
    setDeleteTarget({ kind: "track", track });
  }, []);

  const removeAlbum = useCallback((album: AlbumGroup) => {
    setDeleteTarget({ kind: "album", album });
  }, []);

  const filteredTracks = useMemo(() => {
    const query = normalizeSearch(search);
    const candidates = tracks.filter((track) => trackMatches(track, query) && (genre === "all" || track.genre === genre));
    return [...candidates].sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title, "ru");
      if (sort === "artist") return a.artist.localeCompare(b.artist, "ru");
      if (sort === "album") return a.album.localeCompare(b.album, "ru");
      if (sort === "duration") return b.duration - a.duration;
      return b.addedAt - a.addedAt;
    });
  }, [genre, search, sort, tracks]);

  const genres = useMemo(() => Array.from(new Set(tracks.map((track) => track.genre))).sort(), [tracks]);
  const recentTracks = useMemo(() => [...tracks].filter((track) => track.lastPlayed).sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0)), [tracks]);
  const selectedPlaylist = playlists.find((playlist) => playlist.id === selectedPlaylistId);
  const selectedPlaylistTracks = selectedPlaylist?.trackIds.map((id) => tracks.find((track) => track.id === id)).filter(Boolean) as Track[] | undefined;
  const totalBytes = userTracks.reduce((sum, track) => sum + (track.fileSize ?? track.audioBlob?.size ?? 0), 0);

  const createOrRenamePlaylist = useCallback((name: string) => {
    const cleanName = name.trim();
    if (!cleanName || !playlistDialog) return;
    if (playlistDialog.mode === "rename" && playlistDialog.playlist) {
      const updated = { ...playlistDialog.playlist, name: cleanName, updatedAt: Date.now() };
      setUserPlaylists((current) => current.map((playlist) => playlist.id === updated.id ? updated : playlist));
      void savePlaylist(updated, libraryScope);
      notify("Плейлист переименован");
    } else {
      const playlist: Playlist = { id: newLocalId("playlist"), ownerId: libraryScope, name: cleanName, trackIds: [], createdAt: Date.now(), updatedAt: Date.now() };
      setUserPlaylists((current) => [playlist, ...current]);
      setSelectedPlaylistId(playlist.id);
      setView("playlists");
      void savePlaylist(playlist, libraryScope);
      notify("Плейлист создан");
    }
    setPlaylistDialog(null);
  }, [libraryScope, notify, playlistDialog]);

  const addTrackToPlaylist = useCallback((playlistId: string, track: Track) => {
    const existing = userPlaylists.find((playlist) => playlist.id === playlistId);
    if (!existing) return;
    if (existing.trackIds.includes(track.id)) {
      notify("Трек уже есть в этом плейлисте");
      setPlaylistTarget(null);
      return;
    }
    const updated = { ...existing, trackIds: [...existing.trackIds, track.id], updatedAt: Date.now() };
    setUserPlaylists((current) => current.map((playlist) => playlist.id === playlistId ? updated : playlist));
    void savePlaylist(updated, libraryScope);
    setPlaylistTarget(null);
    notify(`Добавлено в «${updated.name}»`);
  }, [libraryScope, notify, userPlaylists]);

  const createPlaylistWithTrack = useCallback((name: string, track: Track) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const playlist: Playlist = {
      id: newLocalId("playlist"),
      ownerId: libraryScope,
      name: cleanName,
      trackIds: [track.id],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setUserPlaylists((current) => [playlist, ...current]);
    void savePlaylist(playlist, libraryScope);
    setPlaylistTarget(null);
    notify(`Создан плейлист «${cleanName}»`);
  }, [libraryScope, notify]);

  const movePlaylistTrack = useCallback((from: number, to: number) => {
    if (!selectedPlaylist) return;
    const nextIds = [...selectedPlaylist.trackIds];
    const [moved] = nextIds.splice(from, 1);
    if (!moved) return;
    nextIds.splice(to, 0, moved);
    const updated = { ...selectedPlaylist, trackIds: nextIds, updatedAt: Date.now() };
    setUserPlaylists((current) => current.map((playlist) => playlist.id === updated.id ? updated : playlist));
    void savePlaylist(updated, libraryScope);
  }, [libraryScope, selectedPlaylist]);

  const removePlaylist = useCallback((playlist: Playlist) => {
    setDeleteTarget({ kind: "playlist", playlist });
  }, []);

  const confirmDelete = useCallback(() => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === "track") {
      removeTracksFromLibrary([deleteTarget.track], "Трек удалён из медиатеки");
    } else if (deleteTarget.kind === "album") {
      const successMessage = deleteTarget.album.kind === "folder"
        ? `Папка «${deleteTarget.album.name}» удалена`
        : `Альбом «${deleteTarget.album.name}» удалён`;
      removeTracksFromLibrary(deleteTarget.album.tracks, successMessage);
    } else {
      setUserPlaylists((current) => current.filter((item) => item.id !== deleteTarget.playlist.id));
      setSelectedPlaylistId(null);
      void deletePlaylistRecord(deleteTarget.playlist.id, libraryScope);
      notify("Плейлист удалён");
    }
    setDeleteTarget(null);
  }, [deleteTarget, libraryScope, notify, removeTracksFromLibrary]);

  const deleteDialogCopy = deleteTarget?.kind === "track"
    ? {
        title: `Удалить «${deleteTarget.track.title}»?`,
        description: "Трек исчезнет из медиатеки, очереди и всех плейлистов на этом устройстве.",
        confirmLabel: "Удалить трек",
      }
    : deleteTarget?.kind === "album"
      ? {
          title: `Удалить ${deleteTarget.album.kind === "folder" ? "папку" : "альбом"} «${deleteTarget.album.name}»?`,
          description: `${collectionLabel(deleteTarget.album.tracks.length, "Трек", "Трека", "Треков")} из ${deleteTarget.album.kind === "folder" ? "этой папки" : "этого альбома"} будут удалены из медиатеки, очереди и плейлистов.`,
          confirmLabel: deleteTarget.album.kind === "folder" ? "Удалить папку" : "Удалить альбом",
        }
      : deleteTarget?.kind === "playlist"
        ? {
            title: `Удалить плейлист «${deleteTarget.playlist.name}»?`,
            description: "Сами музыкальные файлы останутся в медиатеке.",
            confirmLabel: "Удалить плейлист",
          }
        : null;

  const persistStorage = useCallback(async () => {
    const granted = await navigator.storage?.persist?.();
    await refreshStorage();
    notify(granted ? "Браузер закрепил локальное хранилище" : "Браузер оставил стандартный режим хранения");
  }, [notify, refreshStorage]);

  const resetLibrary = useCallback(async () => {
    await Promise.allSettled(userTracks.map((track) => deleteNativeMedia(track.nativeUri)));
    await resetLocalData(libraryScope);
    setUserTracks([]);
    setUserPlaylists([]);
    player.setQueue([]);
    setSettingsState(defaultSettings);
    setShowResetConfirm(false);
    setShowSettings(false);
    notify(sessionEmail ? "Медиатека аккаунта очищена" : "Гостевая медиатека очищена");
  }, [libraryScope, notify, player, sessionEmail, userTracks]);

  const appStyle = { "--accent": dynamicAccent } as React.CSSProperties;
  const currentTrack = player.currentTrack ?? tracks[0];

  const setLibraryView = (next: LibraryView) => {
    setView(next);
    if (next !== "playlists") setSelectedPlaylistId(null);
  };

  return (
    <div
      className={`auralis-app ${dragActive ? "is-dragging" : ""}`}
      style={appStyle}
      onDragEnter={(event) => {
        event.preventDefault();
        setDragActive(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragActive(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragActive(false);
        void processFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <audio ref={audioRef} className="visually-hidden" preload="metadata" playsInline />
      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        multiple
        accept={mediaInputAccept}
        onChange={(event) => {
          const selected = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void processFiles(selected);
        }}
      />
      <input
        ref={folderInputRef}
        className="visually-hidden"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        multiple
        accept={mediaInputAccept}
        {...folderInputAttributes}
        onChange={(event) => {
          const selected = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void processFiles(selected);
        }}
      />

      <Sidebar
        view={view}
        setView={setLibraryView}
        onFiles={() => void pickFiles()}
        onFolder={() => void pickFolder()}
        onSettings={() => setShowSettings(true)}
        onAuth={() => setShowAuth(true)}
        sessionEmail={sessionEmail}
        trackCount={userTracks.length}
        totalBytes={totalBytes}
      />

      <div className="main-shell">
        <Topbar
          search={search}
          setSearch={setSearch}
          searchRef={searchRef}
          importMenuOpen={importMenuOpen}
          setImportMenuOpen={setImportMenuOpen}
          onFiles={() => void pickFiles()}
          onFolder={() => void pickFolder()}
          onAuth={() => setShowAuth(true)}
          sessionEmail={sessionEmail}
        />

        <main className="content" id="main-content">
          {view === "home" && (
            <HomeView
              tracks={tracks}
              userTrackCount={userTracks.length}
              playlists={playlists}
              player={player}
              onFiles={() => void pickFiles()}
              onFolder={() => void pickFolder()}
              onView={setLibraryView}
              onSelectPlaylist={(id) => {
                setSelectedPlaylistId(id);
                setView("playlists");
              }}
              onToggleFavorite={toggleFavorite}
            />
          )}
          {view === "tracks" && (
            <LibraryTracksView
              tracks={filteredTracks}
              allTracks={tracks}
              player={player}
              search={search}
              sort={sort}
              setSort={setSort}
              genre={genre}
              setGenre={setGenre}
              genres={genres}
              onToggleFavorite={toggleFavorite}
              onAddToPlaylist={setPlaylistTarget}
              onEdit={setTrackEditor}
              onDelete={removeTrack}
              onImport={() => void pickFiles()}
            />
          )}
          {view === "albums" && (
            <AlbumsView tracks={tracks.filter((track) => trackMatches(track, normalizeSearch(search)))} player={player} onDelete={removeAlbum} onEditCover={setAlbumCoverTarget} />
          )}
          {view === "artists" && (
            <ArtistsView tracks={tracks.filter((track) => trackMatches(track, normalizeSearch(search)))} player={player} />
          )}
          {view === "playlists" && (
            <PlaylistsView
              playlists={playlists}
              tracks={tracks}
              selected={selectedPlaylist}
              selectedTracks={selectedPlaylistTracks ?? []}
              player={player}
              onSelect={setSelectedPlaylistId}
              onBack={() => setSelectedPlaylistId(null)}
              onCreate={() => setPlaylistDialog({ mode: "create" })}
              onRename={(playlist) => setPlaylistDialog({ mode: "rename", playlist })}
              onDelete={removePlaylist}
              onMove={movePlaylistTrack}
              onToggleFavorite={toggleFavorite}
              onAddToPlaylist={setPlaylistTarget}
              onEdit={setTrackEditor}
            />
          )}
          {view === "favorites" && (
            <SimpleTrackView
              title="Любимые"
              description="Треки, к которым хочется возвращаться."
              tracks={filteredTracks.filter((track) => track.favorite)}
              player={player}
              onToggleFavorite={toggleFavorite}
              onAddToPlaylist={setPlaylistTarget}
              onEdit={setTrackEditor}
              onDelete={removeTrack}
              emptyTitle="Любимых треков пока нет"
              emptyText="Нажмите на сердце рядом с любым треком."
            />
          )}
          {view === "recent" && (
            <SimpleTrackView
              title="Недавно прослушанные"
              description="История остаётся только на этом устройстве."
              tracks={recentTracks.filter((track) => trackMatches(track, normalizeSearch(search)))}
              player={player}
              onToggleFavorite={toggleFavorite}
              onAddToPlaylist={setPlaylistTarget}
              onEdit={setTrackEditor}
              onDelete={removeTrack}
              emptyTitle="История пока пуста"
              emptyText="Воспроизведите трек — он появится здесь."
            />
          )}
        </main>
      </div>

      <QueuePanel player={player} tracks={tracks} />
      <PlayerBar player={player} onToggleFavorite={toggleFavorite} onExpand={() => setShowNowPlaying(true)} onShowQueue={() => setShowQueueDrawer(true)} />
      <MobileNav view={view} setView={setLibraryView} onSettings={() => setShowSettings(true)} />

      {dragActive && (
        <div className="drop-zone" aria-live="polite">
          <UploadSimple weight="duotone" />
          <strong>Отпустите файлы, чтобы добавить их</strong>
          <span>Аудио и видео с аудиодорожкой</span>
        </div>
      )}
      {importProgress && <ImportProgress progress={importProgress} />}
      {importReport && <ImportReport report={importReport} onClose={() => setImportReport(null)} />}
      {showAuth && (
        <AuthModal
          sessionEmail={sessionEmail}
          trackCount={userTracks.length}
          onSession={(email) => {
            setSessionEmailState(email);
            setShowAuth(false);
            window.location.reload();
          }}
          onClose={() => setShowAuth(false)}
        />
      )}
      {showSettings && (
        <SettingsModal
          settings={settings}
          storage={storageUsage}
          libraryLabel={sessionEmail ? `аккаунта ${sessionEmail}` : "гостевого режима"}
          onUpdate={updateSettings}
          onPersist={() => void persistStorage()}
          onReset={() => { setShowSettings(false); setShowResetConfirm(true); }}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showResetConfirm && (
        <ConfirmModal
          title="Очистить локальную медиатеку?"
          description={`Будут удалены треки, плейлисты, очередь, история и настройки только ${sessionEmail ? `аккаунта ${sessionEmail}` : "гостевого режима"}. Данные других аккаунтов останутся.`}
          confirmLabel="Удалить данные"
          onConfirm={() => void resetLibrary()}
          onClose={() => setShowResetConfirm(false)}
        />
      )}
      {deleteTarget && deleteDialogCopy && (
        <ConfirmModal
          title={deleteDialogCopy.title}
          description={deleteDialogCopy.description}
          confirmLabel={deleteDialogCopy.confirmLabel}
          onConfirm={confirmDelete}
          onClose={() => setDeleteTarget(null)}
        />
      )}
      {playlistDialog && <PlaylistNameModal dialog={playlistDialog} onSubmit={createOrRenamePlaylist} onClose={() => setPlaylistDialog(null)} />}
      {playlistTarget && (
        <AddToPlaylistModal
          track={playlistTarget}
          playlists={userPlaylists}
          onAdd={addTrackToPlaylist}
          onCreate={createPlaylistWithTrack}
          onClose={() => setPlaylistTarget(null)}
        />
      )}
      {trackEditor && (
        <TrackMediaModal
          track={tracks.find((track) => track.id === trackEditor.id) ?? trackEditor}
          onSave={saveTrackMedia}
          onClose={() => setTrackEditor(null)}
        />
      )}
      {albumCoverTarget && (
        <AlbumCoverModal
          album={albumCoverTarget}
          onSave={saveAlbumCover}
          onClose={() => setAlbumCoverTarget(null)}
        />
      )}
      {showNowPlaying && currentTrack && (
        <NowPlayingModal
          player={player}
          track={currentTrack}
          onClose={() => setShowNowPlaying(false)}
          onQueue={() => { setShowNowPlaying(false); setShowQueueDrawer(true); }}
          onToggleFavorite={toggleFavorite}
          onEdit={() => { setShowNowPlaying(false); setTrackEditor(currentTrack); }}
          onKaraoke={() => { setShowNowPlaying(false); setShowKaraoke(true); }}
        />
      )}
      {showKaraoke && currentTrack && (
        <KaraokeScreen
          player={player}
          track={currentTrack}
          onClose={() => setShowKaraoke(false)}
          onEdit={() => { setShowKaraoke(false); setTrackEditor(currentTrack); }}
        />
      )}
      {showQueueDrawer && <QueuePanel player={player} tracks={tracks} mobile onClose={() => setShowQueueDrawer(false)} />}
      {toast && <div className="toast" role="status"><CheckCircle weight="fill" />{toast}</div>}
    </div>
  );
}

function Sidebar({
  view,
  setView,
  onFiles,
  onFolder,
  onSettings,
  onAuth,
  sessionEmail,
  trackCount,
  totalBytes,
}: {
  view: LibraryView;
  setView: (view: LibraryView) => void;
  onFiles: () => void;
  onFolder: () => void;
  onSettings: () => void;
  onAuth: () => void;
  sessionEmail?: string;
  trackCount: number;
  totalBytes: number;
}) {
  const nav: Array<{ view: LibraryView; label: string; icon: ReactNode }> = [
    { view: "home", label: "Главная", icon: <House /> },
    { view: "tracks", label: "Треки", icon: <MusicNotes /> },
    { view: "albums", label: "Альбомы", icon: <VinylRecord /> },
    { view: "artists", label: "Исполнители", icon: <UsersThree /> },
    { view: "playlists", label: "Плейлисты", icon: <PlaylistIcon /> },
    { view: "favorites", label: "Любимые", icon: <Heart /> },
    { view: "recent", label: "Недавние", icon: <ClockCounterClockwise /> },
  ];

  return (
    <aside className="sidebar">
      <button className="brand" type="button" onClick={() => setView("home")} aria-label="Auralis — на главную">
        <span className="brand-mark"><Waveform weight="duotone" /></span>
        <span>Auralis</span>
      </button>
      <nav className="sidebar-nav" aria-label="Основная навигация">
        {nav.map((item) => (
          <button key={item.view} className={view === item.view ? "is-active" : ""} type="button" onClick={() => setView(item.view)} aria-current={view === item.view ? "page" : undefined}>
            {item.icon}<span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-section">
        <span>Моя музыка</span>
        <button type="button" onClick={onFiles}><FileAudio /><span>Импорт файлов</span></button>
        <button type="button" onClick={onFolder}><FolderOpen /><span>Импорт папки</span></button>
      </div>
      <div className="sidebar-spacer" />
      <div className="storage-meter" aria-label={`${collectionLabel(trackCount, "локальный трек", "локальных трека", "локальных треков")}, ${formatBytes(totalBytes)}`}>
        <div><HardDrives /><span>{sessionEmail ? "Медиатека аккаунта" : "Гостевая медиатека"}</span></div>
        <strong>{collectionLabel(trackCount, "трек", "трека", "треков")} · {formatBytes(totalBytes)}</strong>
        <i><span style={{ width: `${Math.min(100, trackCount / 2)}%` }} /></i>
      </div>
      <button className="sidebar-utility" type="button" onClick={onAuth}><UserCircle /> <span>{sessionEmail ?? "Войти в аккаунт"}</span></button>
      <button className="sidebar-utility" type="button" onClick={onSettings}><GearSix /> <span>Настройки</span></button>
    </aside>
  );
}

function Topbar({ search, setSearch, searchRef, importMenuOpen, setImportMenuOpen, onFiles, onFolder, onAuth, sessionEmail }: {
  search: string;
  setSearch: (value: string) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  importMenuOpen: boolean;
  setImportMenuOpen: (value: boolean) => void;
  onFiles: () => void;
  onFolder: () => void;
  onAuth: () => void;
  sessionEmail?: string;
}) {
  return (
    <header className="topbar">
      <button className="mobile-brand" type="button" aria-label="Auralis"><Waveform weight="duotone" /><span>Auralis</span></button>
      <label className="search-field">
        <MagnifyingGlass aria-hidden="true" />
        <input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Треки, альбомы, исполнители..." aria-label="Поиск по медиатеке" />
        {search ? <button type="button" onClick={() => setSearch("")} aria-label="Очистить поиск"><X /></button> : <kbd>⌘ K</kbd>}
      </label>
      <button className="profile-chip" type="button" onClick={onAuth} aria-label="Открыть аккаунт"><UserCircle weight={sessionEmail ? "fill" : "regular"} /><span>{sessionEmail ? sessionEmail.split("@")[0] : "Войти"}</span></button>
      <div className="import-menu-wrap">
        <button className="button button--primary import-button" type="button" onClick={() => setImportMenuOpen(!importMenuOpen)} aria-expanded={importMenuOpen}>
          <UploadSimple /> Импорт <CaretDown />
        </button>
        {importMenuOpen && (
          <div className="import-menu">
            <div className="import-account-hint"><LockKey /><span>Только для {sessionEmail ?? "гостевой медиатеки"}</span></div>
            <button type="button" onClick={onFiles}><FileAudio /><span><strong>Выбрать файлы</strong><small>Аудио или видео с аудиодорожкой</small></span></button>
            <button type="button" onClick={onFolder}><FolderOpen /><span><strong>Выбрать папку</strong><small>Сохранить доступ, если браузер позволяет</small></span></button>
          </div>
        )}
      </div>
    </header>
  );
}

function HomeView({ tracks, userTrackCount, playlists, player, onFiles, onFolder, onView, onSelectPlaylist, onToggleFavorite }: {
  tracks: Track[];
  userTrackCount: number;
  playlists: Playlist[];
  player: ReturnType<typeof useAuralisPlayer>;
  onFiles: () => void;
  onFolder: () => void;
  onView: (view: LibraryView) => void;
  onSelectPlaylist: (id: string) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const current = player.currentTrack ?? tracks[0];
  const recent = [...tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 6);
  return (
    <div className="home-view">
      <header className="page-intro">
        <div><h1>{getGreeting()}</h1><p>Рады снова видеть вас в вашей музыке.</p></div>
      </header>
      {userTrackCount === 0 && (
        <section className="onboarding-strip">
          <div className="onboarding-icon"><UploadSimple weight="duotone" /></div>
          <div><strong>Начните с вашей медиатеки</strong><p>Файлы остаются на устройстве. Auralis считывает теги и обложки локально.</p></div>
          <div className="onboarding-actions"><button className="button button--primary" type="button" onClick={onFiles}>Выбрать файлы</button><button className="button" type="button" onClick={onFolder}>Открыть папку</button></div>
        </section>
      )}
      {current && (
        <section className="continue-section">
          <div className="section-heading"><h2>Продолжить прослушивание</h2></div>
          <div className="hero-player">
            <div className="hero-ambient" style={{ backgroundImage: current.cover ? `url(${current.cover})` : undefined }} />
            <Artwork src={current.cover} alt={current.album} className="hero-cover" />
            <div className="hero-copy">
              <span className="hero-kicker">Сейчас играет</span>
              <h3>{current.title}</h3>
              <p>{current.artist}</p>
              <small>{current.album}{current.year ? ` · ${current.year}` : ""}</small>
              <div className="hero-progress">
                <input className="range" type="range" min="0" max={Math.max(1, player.duration)} value={Math.min(player.currentTime, player.duration || 0)} step="0.1" onChange={(event) => player.seek(Number(event.currentTarget.value))} aria-label="Позиция воспроизведения" style={{ "--range-progress": `${player.duration ? player.currentTime / player.duration * 100 : 0}%` } as React.CSSProperties} />
                <span><i>{formatDuration(player.currentTime)}</i><i>{formatDuration(player.duration)}</i></span>
              </div>
              <div className="hero-controls">
                <button className={`icon-button ${player.shuffle ? "is-active" : ""}`} type="button" onClick={() => player.setShuffle(!player.shuffle)} aria-label="Перемешать"><Shuffle /></button>
                <button className="icon-button" type="button" onClick={player.previous} aria-label="Предыдущий"><SkipBack weight="fill" /></button>
                <button className="play-button" type="button" onClick={player.togglePlay} aria-label={player.isPlaying ? "Пауза" : "Воспроизвести"}>{player.isPlaying ? <Pause weight="fill" /> : <Play weight="fill" />}</button>
                <button className="icon-button" type="button" onClick={player.next} aria-label="Следующий"><SkipForward weight="fill" /></button>
                <button className={`icon-button ${current.favorite ? "is-active" : ""}`} type="button" onClick={() => onToggleFavorite(current.id)} aria-label="Любимый трек"><Heart weight={current.favorite ? "fill" : "regular"} /></button>
              </div>
            </div>
          </div>
        </section>
      )}
      <section>
        <div className="section-heading"><h2>Недавно добавлено</h2><button className="text-button" type="button" onClick={() => onView("tracks")}>Показать все</button></div>
        <div className="album-rail">
          {recent.map((track) => <AlbumTile key={track.id} track={track} onPlay={() => player.playTrack(track.id, recent.map((item) => item.id))} />)}
        </div>
      </section>
      <section>
        <div className="section-heading"><h2>Мои плейлисты</h2><button className="text-button" type="button" onClick={() => onView("playlists")}>Показать все</button></div>
        <div className="playlist-rail">
          {playlists.slice(0, 4).map((playlist) => <PlaylistTile key={playlist.id} playlist={playlist} tracks={tracks} onClick={() => onSelectPlaylist(playlist.id)} />)}
        </div>
      </section>
    </div>
  );
}

function LibraryTracksView({ tracks, allTracks, player, search, sort, setSort, genre, setGenre, genres, onToggleFavorite, onAddToPlaylist, onEdit, onDelete, onImport }: {
  tracks: Track[];
  allTracks: Track[];
  player: ReturnType<typeof useAuralisPlayer>;
  search: string;
  sort: string;
  setSort: (value: string) => void;
  genre: string;
  setGenre: (value: string) => void;
  genres: string[];
  onToggleFavorite: (id: string) => void;
  onAddToPlaylist: (track: Track) => void;
  onEdit: (track: Track) => void;
  onDelete: (track: Track) => void;
  onImport: () => void;
}) {
  return (
    <div>
      <header className="page-heading"><div><span className="eyebrow">Медиатека</span><h1>Все треки</h1><p>{collectionLabel(tracks.length, "трек", "трека", "треков")}{search ? ` по запросу «${search}»` : ""}</p></div><button className="button button--primary" type="button" onClick={onImport}><Plus /> Добавить музыку</button></header>
      <div className="filter-bar">
        <label><SlidersHorizontal /><span className="visually-hidden">Сортировка</span><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="added-desc">Сначала новые</option><option value="title">По названию</option><option value="artist">По исполнителю</option><option value="album">По альбому</option><option value="duration">По длительности</option></select></label>
        <label><VinylRecord /><span className="visually-hidden">Жанр</span><select value={genre} onChange={(event) => setGenre(event.target.value)}><option value="all">Все жанры</option>{genres.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      </div>
      <TrackList tracks={tracks} player={player} contextIds={allTracks.map((track) => track.id)} onToggleFavorite={onToggleFavorite} onAddToPlaylist={onAddToPlaylist} onEdit={onEdit} onDelete={onDelete} />
    </div>
  );
}

function folderLabel(track: Track) {
  const parts = track.relativePath?.split("/").filter(Boolean) ?? [];
  return parts.length > 1 ? parts.at(-2) : undefined;
}

function AlbumsView({ tracks, player, onDelete, onEditCover }: {
  tracks: Track[];
  player: ReturnType<typeof useAuralisPlayer>;
  onDelete: (album: AlbumGroup) => void;
  onEditCover: (album: AlbumGroup) => void;
}) {
  const albums = Array.from(tracks.reduce((map, track) => {
    const folder = folderLabel(track);
    const isFolder = Boolean(folder && (track.album === folder || track.album === "Без альбома"));
    const name = isFolder ? folder! : track.album;
    const key = isFolder ? `folder:${name}` : `album:${track.album}:::${track.artist}`;
    const current = map.get(key) ?? {
      key,
      name,
      artist: isFolder ? "Локальная папка" : track.artist,
      cover: track.cover,
      kind: isFolder ? "folder" as const : "album" as const,
      tracks: [] as Track[],
    };
    current.tracks.push(track);
    if (!current.cover && track.cover) current.cover = track.cover;
    map.set(key, current);
    return map;
  }, new Map<string, AlbumGroup>()).values());
  return (
    <div>
      <header className="page-heading"><div><span className="eyebrow">Коллекция</span><h1>Альбомы</h1><p>{collectionLabel(albums.length, "альбом", "альбома", "альбомов")}</p></div></header>
      {albums.length ? (
        <div className="cover-grid">
          {albums.map((album) => (
            <article className="cover-card-shell" key={album.key}>
              <button className="cover-card" type="button" onClick={() => player.playTrack(album.tracks[0].id, album.tracks.map((track) => track.id))}>
                <span className="cover-card-media"><Artwork src={album.cover} alt={album.name} /><i><Play weight="fill" /></i></span>
                <strong>{album.name}</strong>
                <span>{album.artist} · {album.tracks.length} тр.</span>
              </button>
              <button className="album-edit-button" type="button" onClick={() => onEditCover(album)} aria-label={`Изменить обложку ${album.kind === "folder" ? "папки" : "альбома"} ${album.name}`} title="Изменить обложку">
                <ImageSquare />
              </button>
              <button className="album-delete-button" type="button" onClick={() => onDelete(album)} aria-label={`Удалить ${album.kind === "folder" ? "папку" : "альбом"} ${album.name}`} title={`Удалить ${album.kind === "folder" ? "папку" : "альбом"}`}>
                <Trash />
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state"><VinylRecord weight="duotone" /><strong>Альбомов пока нет</strong><p>Импортируйте треки — альбомы соберутся автоматически по метаданным.</p></div>
      )}
    </div>
  );
}

function ArtistsView({ tracks, player }: { tracks: Track[]; player: ReturnType<typeof useAuralisPlayer> }) {
  const artists = Array.from(tracks.reduce((map, track) => {
    const current = map.get(track.artist) ?? { name: track.artist, cover: track.cover, tracks: [] as Track[] };
    current.tracks.push(track);
    map.set(track.artist, current);
    return map;
  }, new Map<string, { name: string; cover?: string; tracks: Track[] }>()).values());
  return (
    <div><header className="page-heading"><div><span className="eyebrow">Коллекция</span><h1>Исполнители</h1><p>{collectionLabel(artists.length, "исполнитель", "исполнителя", "исполнителей")}</p></div></header><div className="artist-grid">{artists.map((artist) => <button key={artist.name} className="artist-card" type="button" onClick={() => player.playTrack(artist.tracks[0].id, artist.tracks.map((track) => track.id))}><Artwork src={artist.cover} alt={artist.name} /><span><strong>{artist.name}</strong><small>{collectionLabel(artist.tracks.length, "трек", "трека", "треков")}</small></span><i><Play weight="fill" /></i></button>)}</div></div>
  );
}

function PlaylistsView({ playlists, tracks, selected, selectedTracks, player, onSelect, onBack, onCreate, onRename, onDelete, onMove, onToggleFavorite, onAddToPlaylist, onEdit }: {
  playlists: Playlist[];
  tracks: Track[];
  selected?: Playlist;
  selectedTracks: Track[];
  player: ReturnType<typeof useAuralisPlayer>;
  onSelect: (id: string) => void;
  onBack: () => void;
  onCreate: () => void;
  onRename: (playlist: Playlist) => void;
  onDelete: (playlist: Playlist) => void;
  onMove: (from: number, to: number) => void;
  onToggleFavorite: (id: string) => void;
  onAddToPlaylist: (track: Track) => void;
  onEdit: (track: Track) => void;
}) {
  if (selected) {
    return (
      <div><header className="playlist-detail-heading"><button className="icon-button" type="button" onClick={onBack} aria-label="Назад к плейлистам"><ArrowLeft /></button><Artwork src={selectedTracks[0]?.cover} alt={selected.name} /><div><span className="eyebrow">Плейлист</span><h1>{selected.name}</h1><p>{collectionLabel(selectedTracks.length, "трек", "трека", "треков")}</p><div className="playlist-detail-actions"><button className="button button--primary" type="button" disabled={!selectedTracks.length} onClick={() => selectedTracks[0] && player.playTrack(selectedTracks[0].id, selectedTracks.map((track) => track.id))}><Play weight="fill" /> Слушать</button><button className="button" type="button" onClick={() => onRename(selected)}><PencilSimple /> Переименовать</button><button className="button button--danger" type="button" onClick={() => onDelete(selected)}><Trash /> Удалить</button></div></div></header><TrackList tracks={selectedTracks} player={player} contextIds={selected.trackIds} onToggleFavorite={onToggleFavorite} onAddToPlaylist={onAddToPlaylist} onEdit={onEdit} onMove={onMove} emptyTitle="Плейлист пока пуст" emptyText="Добавьте треки из медиатеки." /></div>
    );
  }
  return (
    <div><header className="page-heading"><div><span className="eyebrow">Коллекция</span><h1>Плейлисты</h1><p>Собирайте музыку под настроение.</p></div><button className="button button--primary" type="button" onClick={onCreate}><Plus /> Новый плейлист</button></header><div className="playlist-grid">{playlists.map((playlist) => <PlaylistTile key={playlist.id} playlist={playlist} tracks={tracks} onClick={() => onSelect(playlist.id)} />)}<button className="playlist-create-card" type="button" onClick={onCreate}><Plus /><strong>Создать плейлист</strong><span>Пустой, только ваш</span></button></div></div>
  );
}

function SimpleTrackView({ title, description, tracks, player, onToggleFavorite, onAddToPlaylist, onEdit, onDelete, emptyTitle, emptyText }: {
  title: string;
  description: string;
  tracks: Track[];
  player: ReturnType<typeof useAuralisPlayer>;
  onToggleFavorite: (id: string) => void;
  onAddToPlaylist: (track: Track) => void;
  onEdit: (track: Track) => void;
  onDelete: (track: Track) => void;
  emptyTitle: string;
  emptyText: string;
}) {
  return <div><header className="page-heading"><div><span className="eyebrow">Медиатека</span><h1>{title}</h1><p>{description}</p></div></header><TrackList tracks={tracks} player={player} onToggleFavorite={onToggleFavorite} onAddToPlaylist={onAddToPlaylist} onEdit={onEdit} onDelete={onDelete} emptyTitle={emptyTitle} emptyText={emptyText} /></div>;
}

function AlbumTile({ track, onPlay }: { track: Track; onPlay: () => void }) {
  return <button className="album-tile" type="button" onClick={onPlay}><span><Artwork src={track.cover} alt={track.album} /><i><Play weight="fill" /></i></span><strong>{track.title}</strong><small>{track.artist}</small></button>;
}

function PlaylistTile({ playlist, tracks, onClick }: { playlist: Playlist; tracks: Track[]; onClick: () => void }) {
  const covers = playlist.trackIds.slice(0, 4).map((id) => tracks.find((track) => track.id === id)?.cover).filter(Boolean) as string[];
  // Playlist mosaics can contain object URLs and artwork embedded in local files.
  // eslint-disable-next-line @next/next/no-img-element
  return <button className="playlist-tile" type="button" onClick={onClick}><span className={`playlist-mosaic count-${Math.min(covers.length, 4)}`}>{covers.length ? covers.map((cover, index) => <img key={`${cover}-${index}`} src={cover} alt="" />) : <i><PlaylistIcon weight="duotone" /></i>}</span><span className="playlist-tile-copy"><strong>{playlist.name}</strong><small>{collectionLabel(playlist.trackIds.length, "трек", "трека", "треков")}</small></span><Play weight="fill" /></button>;
}

function MobileNav({ view, setView, onSettings }: { view: LibraryView; setView: (view: LibraryView) => void; onSettings: () => void }) {
  const items: Array<{ view?: LibraryView; label: string; icon: ReactNode; action?: () => void }> = [
    { view: "home", label: "Главная", icon: <House /> },
    { view: "tracks", label: "Треки", icon: <MusicNotes /> },
    { view: "albums", label: "Альбомы", icon: <VinylRecord /> },
    { view: "playlists", label: "Плейлисты", icon: <PlaylistIcon /> },
    { label: "Настройки", icon: <GearSix />, action: onSettings },
  ];
  return <nav className="mobile-nav" aria-label="Мобильная навигация">{items.map((item) => <button key={item.label} type="button" className={item.view === view ? "is-active" : ""} onClick={() => item.view ? setView(item.view) : item.action?.()} aria-current={item.view === view ? "page" : undefined}>{item.icon}<span>{item.label}</span></button>)}</nav>;
}

function Modal({ title, description, onClose, children, wide = false }: { title: string; description?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className={`modal ${wide ? "modal--wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}><header><div><h2>{title}</h2>{description && <p>{description}</p>}</div><button className="icon-button" type="button" onClick={onClose} aria-label="Закрыть"><X /></button></header>{children}</section></div>;
}

function ImportProgress({ progress }: { progress: { done: number; total: number } }) {
  const percent = Math.round(progress.done / progress.total * 100);
  return <div className="import-progress" role="status"><div><UploadSimple weight="duotone" /><span><strong>Собираем медиатеку</strong><small>{progress.done} из {progress.total} файлов</small></span><b>{percent}%</b></div><i><span style={{ width: `${percent}%` }} /></i></div>;
}

function ImportReport({ report, onClose }: { report: ImportResult; onClose: () => void }) {
  return <Modal title="Импорт завершён" description="Auralis сохранил всё, что удалось корректно прочитать." onClose={onClose}><div className="report-grid"><div><CheckCircle weight="duotone" /><strong>{report.imported.length}</strong><span>Добавлено</span></div><div><ClockCounterClockwise weight="duotone" /><strong>{report.duplicates}</strong><span>Дубликаты</span></div><div><WarningCircle weight="duotone" /><strong>{report.unsupported + report.failed.length}</strong><span>Пропущено</span></div></div>{report.failed.length > 0 && <div className="error-list"><strong>Не удалось прочитать</strong>{report.failed.slice(0, 6).map((error) => <div key={error.name}><FileAudio /><span><b>{error.name}</b><small>{error.reason}</small></span></div>)}</div>}<button className="button button--primary button--full" type="button" onClick={onClose}>Готово</button></Modal>;
}

function AuthModal({ sessionEmail, trackCount, onSession, onClose }: { sessionEmail?: string; trackCount: number; onSession: (email?: string) => void; onClose: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [switching, setSwitching] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [moveGuestLibrary, setMoveGuestLibrary] = useState(!sessionEmail && trackCount > 0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!email.includes("@")) return setError("Введите корректную почту");
    if (password.length < 6) return setError("Пароль должен содержать не менее 6 символов");
    if (mode === "register" && password !== confirmPassword) return setError("Пароли не совпадают");
    setBusy(true);
    try {
      const normalized = email.trim().toLowerCase();
      const existing = await getUser(normalized);
      if (mode === "register") {
        if (existing) throw new Error("Аккаунт с этой почтой уже существует на устройстве");
        const user = await createPasswordRecord(normalized, password);
        await saveUser(user);
        if (!sessionEmail && moveGuestLibrary && trackCount > 0) {
          await moveLibraryScope(GUEST_SCOPE, libraryScopeFor(normalized));
        }
      } else {
        if (!existing) throw new Error("Аккаунт не найден на этом устройстве");
        const hash = await hashPassword(password, existing.salt);
        if (hash !== existing.passwordHash) throw new Error("Неверный пароль");
      }
      await setSessionEmail(normalized);
      onSession(normalized);
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : "Не удалось войти");
    } finally {
      setBusy(false);
    }
  };

  if (sessionEmail && !switching) {
    return (
      <Modal title="Аккаунт и медиатека" description="Музыка, плейлисты, очередь и история отделены от других аккаунтов в этом браузере." onClose={onClose}>
        <div className="account-card">
          <UserCircle weight="duotone" />
          <div><strong>{sessionEmail}</strong><span>{collectionLabel(trackCount, "личный трек", "личных трека", "личных треков")}</span></div>
          <CheckCircle weight="fill" />
        </div>
        <div className="account-scope-note"><LockKey /><span><strong>Личная медиатека активна</strong><small>Другие аккаунты не увидят эти файлы после выхода.</small></span></div>
        <div className="account-actions">
          <button className="button button--primary button--full" type="button" onClick={() => setSwitching(true)}><UsersThree /> Сменить аккаунт</button>
          <button className="button button--full" type="button" onClick={async () => { await setSessionEmail(undefined); onSession(undefined); }}>Выйти в гостевой режим</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={mode === "login" ? "Войти в аккаунт" : "Создать аккаунт"}
      description="У каждого аккаунта своя музыка, обложки, тексты, плейлисты и история на этом устройстве."
      onClose={onClose}
    >
      {sessionEmail && <button className="account-back" type="button" onClick={() => setSwitching(false)}><ArrowLeft /> Вернуться к {sessionEmail}</button>}
      <div className="auth-tabs">
        <button type="button" className={mode === "login" ? "is-active" : ""} onClick={() => { setMode("login"); setError(""); }}>Вход</button>
        <button type="button" className={mode === "register" ? "is-active" : ""} onClick={() => { setMode("register"); setError(""); }}>Регистрация</button>
      </div>
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <label><span>Почта</span><input autoFocus required type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" /></label>
        <label><span>Пароль</span><input required minLength={6} type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="Не менее 6 символов" /></label>
        {mode === "register" && <label><span>Повторите пароль</span><input required minLength={6} type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" placeholder="Ещё раз пароль" /></label>}
        {mode === "register" && !sessionEmail && trackCount > 0 && (
          <label className="auth-option">
            <input type="checkbox" checked={moveGuestLibrary} onChange={(event) => setMoveGuestLibrary(event.target.checked)} />
            <span><strong>Перенести гостевую медиатеку</strong><small>{collectionLabel(trackCount, "трек станет личным", "трека станут личными", "треков станут личными")} для нового аккаунта.</small></span>
          </label>
        )}
        {error && <p className="form-error"><WarningCircle /> {error}</p>}
        <button className="button button--primary button--full" type="submit" disabled={busy}><LockKey /> {busy ? "Проверяем..." : mode === "login" ? "Войти" : "Создать аккаунт"}</button>
      </form>
      <p className="local-note"><CloudSlash /> Почта и хеш пароля хранятся в IndexedDB. Музыка не отправляется на сервер, поэтому аккаунт действует только в этом браузере.</p>
    </Modal>
  );
}

function SettingsModal({ settings, storage, libraryLabel, onUpdate, onPersist, onReset, onClose }: { settings: AppSettings; storage: { usage: number; quota: number; persistent: boolean }; libraryLabel: string; onUpdate: (settings: AppSettings) => void; onPersist: () => void; onReset: () => void; onClose: () => void }) {
  const ratio = storage.quota ? storage.usage / storage.quota * 100 : 0;
  return <Modal title="Настройки" description={`Параметры и очистка относятся только к медиатеке ${libraryLabel}.`} onClose={onClose}><div className="settings-list"><label className="settings-row"><span><Waveform /><i><strong>Уменьшить анимацию</strong><small>Меньше движения и плавных переходов</small></i></span><input type="checkbox" checked={settings.reduceMotion} onChange={(event) => onUpdate({ ...settings, reduceMotion: event.target.checked })} /></label><div className="storage-card"><div><span><HardDrives /><strong>Хранилище браузера</strong></span><b>{formatBytes(storage.usage)} / {formatBytes(storage.quota)}</b></div><i><span style={{ width: `${Math.min(100, ratio)}%` }} /></i><p>{storage.persistent ? <><Check /> Хранилище закреплено браузером</> : "Браузер может очистить данные при нехватке места"}</p><button className="button" type="button" onClick={onPersist} disabled={storage.persistent}>{storage.persistent ? "Уже закреплено" : "Защитить хранилище"}</button></div><button className="button button--danger button--full" type="button" onClick={onReset}><Trash /> Очистить эту медиатеку</button></div></Modal>;
}

function ConfirmModal({ title, description, confirmLabel, onConfirm, onClose }: { title: string; description: string; confirmLabel: string; onConfirm: () => void; onClose: () => void }) {
  return <Modal title={title} description={description} onClose={onClose}><div className="modal-actions"><button className="button" type="button" onClick={onClose}>Отмена</button><button className="button button--danger" type="button" onClick={onConfirm}><Trash /> {confirmLabel}</button></div></Modal>;
}

function PlaylistNameModal({ dialog, onSubmit, onClose }: { dialog: { mode: "create" | "rename"; playlist?: Playlist }; onSubmit: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(dialog.playlist?.name ?? "");
  return <Modal title={dialog.mode === "create" ? "Новый плейлист" : "Переименовать плейлист"} onClose={onClose}><form className="form-stack" onSubmit={(event) => { event.preventDefault(); onSubmit(name); }}><label><span>Название</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="Например, Ночной город" /></label><button className="button button--primary button--full" type="submit" disabled={!name.trim()}>{dialog.mode === "create" ? <Plus /> : <PencilSimple />} {dialog.mode === "create" ? "Создать" : "Сохранить"}</button></form></Modal>;
}

function AddToPlaylistModal({ track, playlists, onAdd, onCreate, onClose }: { track: Track; playlists: Playlist[]; onAdd: (playlistId: string, track: Track) => void; onCreate: (name: string, track: Track) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  return <Modal title="Добавить в плейлист" description={`«${track.title}» · ${track.artist}`} onClose={onClose}>{playlists.length > 0 && <div className="playlist-picker">{playlists.map((playlist) => <button key={playlist.id} type="button" onClick={() => onAdd(playlist.id, track)}><PlaylistIcon /><span><strong>{playlist.name}</strong><small>{collectionLabel(playlist.trackIds.length, "трек", "трека", "треков")}</small></span><Plus /></button>)}</div>}<form className="inline-create" onSubmit={(event) => { event.preventDefault(); onCreate(name, track); }}><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Новый плейлист" aria-label="Название нового плейлиста" /><button className="button button--primary" type="submit" disabled={!name.trim()}><Plus /> Создать</button></form></Modal>;
}

function CoverPicker({ cover, onChange, label }: { cover?: string; onChange: (cover?: string) => void; label: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selectCover = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      onChange(await prepareCover(file));
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Не удалось подготовить обложку");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cover-editor">
      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          void selectCover(file);
        }}
      />
      <button className="cover-editor-preview" type="button" onClick={() => inputRef.current?.click()} aria-label={`Выбрать обложку для ${label}`}>
        <Artwork src={cover} alt={`Обложка ${label}`} />
        <span><ImageSquare weight="duotone" />{busy ? "Обрабатываем…" : "Выбрать изображение"}</span>
      </button>
      <div className="cover-editor-copy">
        <strong>Обложка</strong>
        <p>Изображение будет обрезано до квадрата и сохранено только в этом браузере.</p>
        <div>
          <button className="button" type="button" onClick={() => inputRef.current?.click()} disabled={busy}><ImageSquare /> {cover ? "Заменить" : "Добавить"}</button>
          {cover && <button className="button button--danger" type="button" onClick={() => onChange(undefined)} disabled={busy}><Trash /> Удалить</button>}
        </div>
        {error && <p className="form-error"><WarningCircle /> {error}</p>}
      </div>
    </div>
  );
}

function TrackMediaModal({ track, onSave, onClose }: {
  track: Track;
  onSave: (trackId: string, edits: TrackMediaEdits) => void;
  onClose: () => void;
}) {
  const [cover, setCover] = useState(track.cover);
  const [lyricsText, setLyricsText] = useState(track.lyricsText ?? "");
  const [lyricsError, setLyricsError] = useState("");
  const lyricsInputRef = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => parseLyrics(lyricsText, track.duration), [lyricsText, track.duration]);
  const lineCount = parsed.lines.length;

  const loadLyricsFile = async (file?: File) => {
    if (!file) return;
    setLyricsError("");
    try {
      setLyricsText(await file.text());
    } catch {
      setLyricsError("Не удалось прочитать файл текста");
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cleanText = lyricsText.trim();
    const nextLyrics = cleanText ? parseLyrics(cleanText, track.duration) : undefined;
    onSave(track.id, {
      cover,
      lyrics: nextLyrics?.lines.length ? nextLyrics.lines : undefined,
      lyricsText: cleanText || undefined,
      lyricsMode: nextLyrics?.lines.length ? nextLyrics.mode : undefined,
    });
  };

  return (
    <Modal title="Обложка и текст" description={`«${track.title}» · ${track.artist}`} onClose={onClose} wide>
      <form className="track-media-form" onSubmit={submit}>
        <CoverPicker cover={cover} onChange={setCover} label={`трека «${track.title}»`} />
        <section className="lyrics-editor">
          <div className="lyrics-editor-heading">
            <div><FileText weight="duotone" /><span><strong>Текст песни</strong><small>Обычный TXT или синхронизированный LRC</small></span></div>
            <input
              ref={lyricsInputRef}
              className="visually-hidden"
              type="file"
              accept=".lrc,.txt,text/plain"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void loadLyricsFile(file);
              }}
            />
            <button className="button" type="button" onClick={() => lyricsInputRef.current?.click()}><UploadSimple /> Загрузить LRC/TXT</button>
          </div>
          <label>
            <span className="visually-hidden">Текст песни</span>
            <textarea
              value={lyricsText}
              onChange={(event) => setLyricsText(event.target.value)}
              placeholder={"Каждая строка обычного текста будет подсвечиваться автоматически.\n\nДля точной синхронизации используйте LRC:\n[00:12.50] Первая строка\n[00:16.20] Следующая строка"}
              spellCheck
            />
          </label>
          <div className={`lyrics-sync-status ${lyricsText.trim() ? "has-lyrics" : ""}`}>
            {lyricsText.trim() ? (parsed.mode === "lrc" ? <ClockCounterClockwise weight="duotone" /> : <MagicWand weight="duotone" />) : <FileText weight="duotone" />}
            <span>
              <strong>{!lyricsText.trim() ? "Текст пока не добавлен" : parsed.mode === "lrc" ? "Точная LRC-синхронизация" : "Автоматическое караоке"}</strong>
              <small>{!lyricsText.trim() ? "Добавьте строки вручную или загрузите файл." : parsed.mode === "lrc" ? `${collectionLabel(lineCount, "строка", "строки", "строк")} с временными метками.` : `${collectionLabel(lineCount, "строка", "строки", "строк")} равномерно распределятся по длительности трека.`}</small>
            </span>
          </div>
          {lyricsError && <p className="form-error"><WarningCircle /> {lyricsError}</p>}
          {lyricsText && <button className="text-button lyrics-clear" type="button" onClick={() => setLyricsText("")}><Trash /> Удалить текст</button>}
        </section>
        <div className="modal-actions track-media-actions">
          <button className="button" type="button" onClick={onClose}>Отмена</button>
          <button className="button button--primary" type="submit"><FloppyDisk /> Сохранить</button>
        </div>
      </form>
    </Modal>
  );
}

function AlbumCoverModal({ album, onSave, onClose }: {
  album: AlbumGroup;
  onSave: (album: AlbumGroup, cover?: string) => void;
  onClose: () => void;
}) {
  const [cover, setCover] = useState(album.cover);
  const subject = album.kind === "folder" ? "папки" : "альбома";
  return (
    <Modal title={`Обложка ${subject}`} description={`«${album.name}» · ${collectionLabel(album.tracks.length, "трек", "трека", "треков")}`} onClose={onClose}>
      <CoverPicker cover={cover} onChange={setCover} label={`${subject} «${album.name}»`} />
      <p className="local-note"><HardDrives /> Обложка применится ко всем трекам в этой {album.kind === "folder" ? "папке" : "группе альбома"}.</p>
      <div className="modal-actions">
        <button className="button" type="button" onClick={onClose}>Отмена</button>
        <button className="button button--primary" type="button" onClick={() => onSave(album, cover)}><FloppyDisk /> Сохранить</button>
      </div>
    </Modal>
  );
}

function NowPlayingModal({ player, track, onClose, onQueue, onToggleFavorite, onEdit, onKaraoke }: {
  player: ReturnType<typeof useAuralisPlayer>;
  track: Track;
  onClose: () => void;
  onQueue: () => void;
  onToggleFavorite: (id: string) => void;
  onEdit: () => void;
  onKaraoke: () => void;
}) {
  const preview = lyricsPreview(track.lyrics ?? [], player.currentTime, 5);
  return (
    <div className="now-playing" role="dialog" aria-modal="true" aria-label="Текущий трек">
      <div className="now-playing-ambient" style={{ backgroundImage: track.cover ? `url(${track.cover})` : undefined }} />
      <header>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Закрыть"><CaretDown /></button>
        <span>Сейчас играет</span>
        <button className="icon-button" type="button" onClick={onQueue} aria-label="Открыть очередь"><ListBullets /></button>
      </header>
      <div className="now-playing-body">
        <Artwork src={track.cover} alt={track.album} />
        <div className="now-playing-copy">
          <div><h2>{track.title}</h2><p>{track.artist}</p></div>
          <div className="now-playing-copy-actions">
            <button className="icon-button" type="button" onClick={onEdit} aria-label="Изменить обложку и текст"><PencilSimple /></button>
            <button className={`icon-button ${track.favorite ? "is-active" : ""}`} type="button" onClick={() => onToggleFavorite(track.id)} aria-label="Любимый трек"><Heart weight={track.favorite ? "fill" : "regular"} /></button>
          </div>
        </div>
        <input className="range" type="range" min="0" max={Math.max(1, player.duration)} value={Math.min(player.currentTime, player.duration || 0)} step="0.1" onChange={(event) => player.seek(Number(event.currentTarget.value))} aria-label="Позиция воспроизведения" style={{ "--range-progress": `${player.duration ? player.currentTime / player.duration * 100 : 0}%` } as React.CSSProperties} />
        <div className="now-playing-times"><span>{formatDuration(player.currentTime)}</span><span>-{formatDuration(Math.max(0, player.duration - player.currentTime))}</span></div>
        <div className="now-playing-controls">
          <button className={`icon-button ${player.shuffle ? "is-active" : ""}`} type="button" onClick={() => player.setShuffle(!player.shuffle)} aria-label="Перемешать"><Shuffle /></button>
          <button className="icon-button" type="button" onClick={player.previous} aria-label="Предыдущий"><SkipBack weight="fill" /></button>
          <button className="play-button play-button--large" type="button" onClick={player.togglePlay} aria-label={player.isPlaying ? "Пауза" : "Воспроизвести"}>{player.isPlaying ? <Pause weight="fill" /> : <Play weight="fill" />}</button>
          <button className="icon-button" type="button" onClick={player.next} aria-label="Следующий"><SkipForward weight="fill" /></button>
          <button className={`icon-button ${player.repeat !== "off" ? "is-active" : ""}`} type="button" onClick={player.cycleRepeat} aria-label="Режим повтора"><ClockCounterClockwise /></button>
        </div>
        <section className={`lyrics-preview-card ${preview.lines.length ? "has-lyrics" : "is-empty"}`}>
          <div className="lyrics-preview-heading"><span><MicrophoneStage weight="duotone" /><strong>Текст песни</strong></span>{track.lyricsMode === "lrc" && <small>Синхронизирован</small>}</div>
          {preview.lines.length ? (
            <div className="lyrics-preview-lines" aria-label="Предпросмотр текста">
              {preview.lines.map((line, index) => {
                const sourceIndex = preview.start + index;
                const state = sourceIndex === preview.active ? "is-active" : sourceIndex < preview.active ? "is-past" : "is-upcoming";
                return <p className={state} key={`${line.time}-${sourceIndex}`}>{line.text}</p>;
              })}
            </div>
          ) : (
            <div className="lyrics-preview-empty"><FileText weight="duotone" /><p>Добавьте текст вручную или загрузите LRC — всё останется на устройстве.</p></div>
          )}
          <button className="lyrics-preview-button" type="button" onClick={preview.lines.length ? onKaraoke : onEdit}>
            {preview.lines.length ? <MicrophoneStage /> : <PencilSimple />}
            {preview.lines.length ? "Открыть караоке" : "Добавить текст"}
          </button>
        </section>
      </div>
    </div>
  );
}
