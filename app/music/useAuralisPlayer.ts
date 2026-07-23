"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type { ReadableFileHandle } from "./importer";
import {
  clearNativeNowPlaying,
  configureNativeAudio,
  listenForNativeBackground,
  listenForNativeRemoteCommands,
  nativeMediaSource,
  updateNativeNowPlaying,
  updateNativePlayback,
} from "./native";
import type { PlayerSnapshot, RepeatMode, Track } from "./types";

interface PlayerOptions {
  tracks: Track[];
  audioRef: RefObject<HTMLAudioElement | null>;
  initialSnapshot?: PlayerSnapshot;
  onSnapshot: (snapshot: PlayerSnapshot) => void;
  onTrackPlayed: (trackId: string) => void;
  onError: (message: string) => void;
}

async function resolveTrackSource(track: Track) {
  if (track.source === "blob" && track.audioBlob) {
    return { src: URL.createObjectURL(track.audioBlob), revoke: true };
  }
  if (track.source === "handle" && track.fileHandle) {
    const handle = track.fileHandle as ReadableFileHandle;
    let permission = await handle.queryPermission?.({ mode: "read" });
    if (permission !== "granted") permission = await handle.requestPermission?.({ mode: "read" });
    if (permission !== "granted") {
      throw new Error("Доступ к папке отозван. Выберите её снова через импорт.");
    }
    const file = await handle.getFile();
    return { src: URL.createObjectURL(file), revoke: true };
  }
  if (track.source === "native" && track.nativeUri) {
    return { src: await nativeMediaSource(track.nativeUri), revoke: false };
  }
  throw new Error("Источник трека больше недоступен");
}

export function useAuralisPlayer({
  tracks,
  audioRef,
  initialSnapshot,
  onSnapshot,
  onTrackPlayed,
  onError,
}: PlayerOptions) {
  const initialTrackId = initialSnapshot?.currentTrackId && tracks.some((track) => track.id === initialSnapshot.currentTrackId)
    ? initialSnapshot.currentTrackId
    : tracks[0]?.id;
  const initialQueue = initialSnapshot?.queue.filter((id) => tracks.some((track) => track.id === id));
  const [currentTrackId, setCurrentTrackId] = useState<string | undefined>(initialTrackId);
  const [queue, setQueue] = useState<string[]>(initialQueue?.length ? initialQueue : tracks.map((track) => track.id));
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(initialSnapshot?.currentTime ?? 0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(initialSnapshot?.volume ?? 0.72);
  const [muted, setMuted] = useState(initialSnapshot?.muted ?? false);
  const [shuffle, setShuffle] = useState(initialSnapshot?.shuffle ?? false);
  const [repeat, setRepeat] = useState<RepeatMode>(initialSnapshot?.repeat ?? "off");
  const objectUrlRef = useRef<string | null>(null);
  const pendingPlayRef = useRef(false);
  const resumeTimeRef = useRef(initialSnapshot?.currentTime ?? 0);
  const playedTrackRef = useRef<string | null>(null);
  const snapshotRef = useRef<PlayerSnapshot>({
    currentTrackId: initialTrackId,
    queue: initialQueue?.length ? initialQueue : tracks.map((track) => track.id),
    currentTime: initialSnapshot?.currentTime ?? 0,
    volume: initialSnapshot?.volume ?? 0.72,
    muted: initialSnapshot?.muted ?? false,
    shuffle: initialSnapshot?.shuffle ?? false,
    repeat: initialSnapshot?.repeat ?? "off",
  });

  const effectiveCurrentTrackId = tracks.some((track) => track.id === currentTrackId) ? currentTrackId : tracks[0]?.id;
  const currentTrack = useMemo(
    () => tracks.find((track) => track.id === effectiveCurrentTrackId),
    [effectiveCurrentTrackId, tracks],
  );
  const tracksRef = useRef(tracks);

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  const snapshot = useCallback(
    (): PlayerSnapshot => ({
      currentTrackId: effectiveCurrentTrackId,
      queue,
      currentTime,
      volume,
      muted,
      shuffle,
      repeat,
    }),
    [effectiveCurrentTrackId, currentTime, muted, queue, repeat, shuffle, volume],
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    void configureNativeAudio().catch(() => {
      onError("iOS не смог включить фоновое воспроизведение");
    });
    audio.preload = "metadata";
    audio.volume = initialSnapshot?.volume ?? 0.72;
    audio.muted = initialSnapshot?.muted ?? false;
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, [audioRef, initialSnapshot?.muted, initialSnapshot?.volume, onError]);

  useEffect(() => {
    const audio = audioRef.current;
    const sourceTrack = tracksRef.current.find((track) => track.id === effectiveCurrentTrackId);
    if (!audio) return;
    if (!sourceTrack) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
      pendingPlayRef.current = false;
      playedTrackRef.current = null;
      setIsPlaying(false);
      setIsLoading(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setDuration(sourceTrack.duration || 0);

    void (async () => {
      try {
        const resolved = await resolveTrackSource(sourceTrack);
        if (cancelled) {
          if (resolved.revoke) URL.revokeObjectURL(resolved.src);
          return;
        }
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = resolved.revoke ? resolved.src : null;
        audio.src = resolved.src;
        audio.load();
      } catch (error) {
        setIsLoading(false);
        pendingPlayRef.current = false;
        onError(error instanceof Error ? error.message : "Не удалось открыть трек");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [audioRef, effectiveCurrentTrackId, onError]);

  const orderedQueue = useMemo(
    () => queue.filter((id) => tracks.some((track) => track.id === id)),
    [queue, tracks],
  );

  const selectAdjacent = useCallback(
    (direction: 1 | -1, fromEnded = false) => {
      if (!orderedQueue.length) return;
      if (repeat === "track" && fromEnded && audioRef.current) {
        audioRef.current.currentTime = 0;
        void audioRef.current.play();
        return;
      }
      let nextId: string | undefined;
      if (shuffle && orderedQueue.length > 1) {
        const candidates = orderedQueue.filter((id) => id !== effectiveCurrentTrackId);
        nextId = candidates[Math.floor(Math.random() * candidates.length)];
      } else {
        const currentIndex = Math.max(0, orderedQueue.indexOf(effectiveCurrentTrackId ?? ""));
        const nextIndex = currentIndex + direction;
        if (nextIndex >= 0 && nextIndex < orderedQueue.length) nextId = orderedQueue[nextIndex];
        else if (repeat === "queue") nextId = orderedQueue[(nextIndex + orderedQueue.length) % orderedQueue.length];
      }

      if (!nextId) {
        if (fromEnded) setIsPlaying(false);
        return;
      }
      resumeTimeRef.current = 0;
      pendingPlayRef.current = isPlaying || fromEnded;
      setCurrentTime(0);
      setCurrentTrackId(nextId);
    },
    [audioRef, effectiveCurrentTrackId, isPlaying, orderedQueue, repeat, shuffle],
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onLoadedMetadata = () => {
      const resolvedDuration = Number.isFinite(audio.duration) ? audio.duration : currentTrack?.duration ?? 0;
      setDuration(resolvedDuration);
      const resume = Math.min(resumeTimeRef.current, Math.max(0, resolvedDuration - 0.5));
      if (resume > 0) audio.currentTime = resume;
      setCurrentTime(audio.currentTime || 0);
      resumeTimeRef.current = 0;
      setIsLoading(false);
      if (pendingPlayRef.current) {
        pendingPlayRef.current = false;
        void audio.play().catch(() => setIsPlaying(false));
      }
    };
    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
    };
    const onPlay = () => {
      setIsPlaying(true);
      if (effectiveCurrentTrackId && playedTrackRef.current !== effectiveCurrentTrackId) {
        playedTrackRef.current = effectiveCurrentTrackId;
        onTrackPlayed(effectiveCurrentTrackId);
      }
    };
    const onPause = () => setIsPlaying(false);
    const onEnded = () => selectAdjacent(1, true);
    const onErrorEvent = () => {
      setIsLoading(false);
      if (audio.error) onError("Браузер не смог воспроизвести этот файл");
    };

    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onErrorEvent);
    return () => {
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onErrorEvent);
    };
  }, [audioRef, currentTrack?.duration, effectiveCurrentTrackId, onError, onTrackPlayed, selectAdjacent]);

  useEffect(() => {
    snapshotRef.current = snapshot();
  }, [snapshot]);

  useEffect(() => {
    const timer = window.setInterval(() => onSnapshot(snapshotRef.current), 4_000);
    return () => {
      window.clearInterval(timer);
      onSnapshot(snapshotRef.current);
    };
  }, [onSnapshot]);

  useEffect(() => {
    if (!("mediaSession" in navigator) || !currentTrack) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      artwork: currentTrack.cover
        ? [{
            src: currentTrack.cover,
            sizes: "512x512",
            type: currentTrack.cover.startsWith("data:image/png")
              ? "image/png"
              : currentTrack.cover.startsWith("data:image/webp")
                ? "image/webp"
                : "image/jpeg",
          }]
        : [],
    });
  }, [currentTrack]);

  useEffect(() => {
    if (!currentTrack) {
      void clearNativeNowPlaying();
      return;
    }
    void updateNativeNowPlaying({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      duration: duration || currentTrack.duration,
      artwork: currentTrack.cover,
    });
  }, [
    currentTrack,
    duration,
  ]);

  const playTrack = useCallback((trackId: string, context?: string[]) => {
    if (context?.length) setQueue(context);
    if (trackId === effectiveCurrentTrackId) {
      const audio = audioRef.current;
      if (audio) void audio.play().catch(() => onError("Воспроизведение заблокировано браузером"));
      return;
    }
    resumeTimeRef.current = 0;
    pendingPlayRef.current = true;
    setCurrentTime(0);
    setCurrentTrackId(trackId);
  }, [audioRef, effectiveCurrentTrackId, onError]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!effectiveCurrentTrackId) {
      const first = orderedQueue[0] ?? tracks[0]?.id;
      if (first) playTrack(first, orderedQueue.length ? orderedQueue : tracks.map((track) => track.id));
      return;
    }
    if (!audio || isLoading) {
      pendingPlayRef.current = true;
      return;
    }
    if (audio.paused) void audio.play().catch(() => onError("Нажмите Play ещё раз, чтобы начать воспроизведение"));
    else audio.pause();
  }, [audioRef, effectiveCurrentTrackId, isLoading, onError, orderedQueue, playTrack, tracks]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(seconds, duration || audio.duration || 0));
    setCurrentTime(audio.currentTime);
  }, [audioRef, duration]);

  const setVolume = useCallback((next: number) => {
    const normalized = Math.max(0, Math.min(1, next));
    setVolumeState(normalized);
    if (audioRef.current) {
      audioRef.current.volume = normalized;
      if (normalized > 0 && audioRef.current.muted) {
        audioRef.current.muted = false;
        setMuted(false);
      }
    }
  }, [audioRef]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    if (audioRef.current) audioRef.current.muted = next;
  }, [audioRef, muted]);

  const cycleRepeat = useCallback(() => {
    setRepeat((current) => (current === "off" ? "queue" : current === "queue" ? "track" : "off"));
  }, []);

  const addToQueue = useCallback((trackId: string) => {
    setQueue((current) => (current.includes(trackId) ? current : [...current, trackId]));
  }, []);

  const removeFromQueue = useCallback((trackId: string) => {
    setQueue((current) => current.filter((id) => id !== trackId));
  }, []);

  const moveQueueItem = useCallback((from: number, to: number) => {
    setQueue((current) => {
      const next = [...current];
      const [moved] = next.splice(from, 1);
      if (!moved) return current;
      next.splice(to, 0, moved);
      return next;
    });
  }, []);

  const playbackSecond = Math.floor(currentTime);

  useEffect(() => {
    void updateNativePlayback({
      isPlaying,
      position: playbackSecond,
      duration: duration || currentTrack?.duration || 0,
    });
  }, [currentTrack?.duration, duration, isPlaying, playbackSecond]);

  useEffect(() => {
    let disposed = false;
    let removeListener = () => undefined;
    void listenForNativeRemoteCommands((event) => {
      if (event.command === "play") {
        const audio = audioRef.current;
        if (audio?.paused) void audio.play();
      } else if (event.command === "pause") {
        audioRef.current?.pause();
      } else if (event.command === "toggle") {
        togglePlay();
      } else if (event.command === "previous") {
        selectAdjacent(-1);
      } else if (event.command === "next") {
        selectAdjacent(1);
      } else if (event.command === "seekBy") {
        seek((audioRef.current?.currentTime ?? 0) + event.offset);
      } else if (event.command === "seekTo") {
        seek(event.position);
      }
    }).then((remove) => {
      if (disposed) remove();
      else removeListener = remove;
    });
    return () => {
      disposed = true;
      removeListener();
    };
  }, [audioRef, seek, selectAdjacent, togglePlay]);

  useEffect(() => {
    let disposed = false;
    let removeListener = () => undefined;
    void listenForNativeBackground(() => onSnapshot(snapshotRef.current)).then((remove) => {
      if (disposed) remove();
      else removeListener = remove;
    });
    return () => {
      disposed = true;
      removeListener();
    };
  }, [onSnapshot]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.setActionHandler("play", togglePlay);
    navigator.mediaSession.setActionHandler("pause", togglePlay);
    navigator.mediaSession.setActionHandler("previoustrack", () => selectAdjacent(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => selectAdjacent(1));
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (typeof details.seekTime === "number") seek(details.seekTime);
    });
    return () => {
      navigator.mediaSession.setActionHandler("play", null);
      navigator.mediaSession.setActionHandler("pause", null);
      navigator.mediaSession.setActionHandler("previoustrack", null);
      navigator.mediaSession.setActionHandler("nexttrack", null);
      navigator.mediaSession.setActionHandler("seekto", null);
    };
  }, [seek, selectAdjacent, togglePlay]);

  return {
    currentTrack,
    currentTrackId: effectiveCurrentTrackId,
    currentTime,
    duration: duration || currentTrack?.duration || 0,
    isPlaying,
    isLoading,
    volume,
    muted,
    shuffle,
    repeat,
    queue: orderedQueue,
    setQueue,
    setShuffle,
    playTrack,
    togglePlay,
    previous: () => selectAdjacent(-1),
    next: () => selectAdjacent(1),
    seek,
    setVolume,
    toggleMute,
    cycleRepeat,
    addToQueue,
    removeFromQueue,
    moveQueueItem,
  };
}

export type AuralisPlayer = ReturnType<typeof useAuralisPlayer>;
