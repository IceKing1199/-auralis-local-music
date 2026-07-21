"use client";

import {
  ArrowsOut,
  Heart,
  ListBullets,
  Pause,
  Play,
  Repeat,
  RepeatOnce,
  Shuffle,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  SpeakerSlash,
} from "@phosphor-icons/react";
import type { AuralisPlayer } from "../music/useAuralisPlayer";
import { formatDuration } from "../music/importer";
import { Artwork } from "./Artwork";

interface PlayerBarProps {
  player: AuralisPlayer;
  onToggleFavorite: (id: string) => void;
  onExpand: () => void;
  onShowQueue: () => void;
}

export function PlayerBar({ player, onToggleFavorite, onExpand, onShowQueue }: PlayerBarProps) {
  const track = player.currentTrack;
  if (!track) return null;
  const progress = Math.min(player.currentTime, player.duration || 0);

  return (
    <section className="player-bar" aria-label="Плеер">
      <button className="player-track" type="button" onClick={onExpand} aria-label="Открыть текущий трек">
        <Artwork src={track.cover} alt={track.album} className="player-cover" />
        <span className="player-track-copy">
          <strong>{track.title}</strong>
          <span>{track.artist}</span>
        </span>
      </button>

      <button
        className={`icon-button player-favorite ${track.favorite ? "is-active" : ""}`}
        type="button"
        onClick={() => onToggleFavorite(track.id)}
        aria-label={track.favorite ? "Убрать из любимых" : "Добавить в любимые"}
        aria-pressed={track.favorite}
      >
        <Heart weight={track.favorite ? "fill" : "regular"} />
      </button>

      <div className="player-controls">
        <button className={`icon-button control-secondary ${player.shuffle ? "is-active" : ""}`} type="button" onClick={() => player.setShuffle(!player.shuffle)} aria-label="Перемешать" aria-pressed={player.shuffle}>
          <Shuffle />
        </button>
        <button className="icon-button control-secondary" type="button" onClick={player.previous} aria-label="Предыдущий трек">
          <SkipBack weight="fill" />
        </button>
        <button className="play-button play-button--bar" type="button" onClick={player.togglePlay} aria-label={player.isPlaying ? "Пауза" : "Воспроизвести"}>
          {player.isPlaying ? <Pause weight="fill" /> : <Play weight="fill" />}
        </button>
        <button className="icon-button control-secondary" type="button" onClick={player.next} aria-label="Следующий трек">
          <SkipForward weight="fill" />
        </button>
        <button className={`icon-button control-secondary ${player.repeat !== "off" ? "is-active" : ""}`} type="button" onClick={player.cycleRepeat} aria-label={`Повтор: ${player.repeat}`}>
          {player.repeat === "track" ? <RepeatOnce /> : <Repeat />}
        </button>
      </div>

      <div className="player-progress">
        <span>{formatDuration(progress)}</span>
        <input
          className="range"
          type="range"
          min="0"
          max={Math.max(1, player.duration)}
          step="0.1"
          value={progress}
          onChange={(event) => player.seek(Number(event.currentTarget.value))}
          aria-label="Позиция воспроизведения"
          style={{ "--range-progress": `${player.duration ? (progress / player.duration) * 100 : 0}%` } as React.CSSProperties}
        />
        <span>{formatDuration(player.duration)}</span>
      </div>

      <div className="player-utilities">
        <button className="icon-button control-secondary" type="button" onClick={onShowQueue} aria-label="Открыть очередь">
          <ListBullets />
        </button>
        <button className="icon-button control-secondary" type="button" onClick={player.toggleMute} aria-label={player.muted ? "Включить звук" : "Выключить звук"}>
          {player.muted ? <SpeakerSlash /> : <SpeakerHigh />}
        </button>
        <input
          className="range volume-range"
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={player.muted ? 0 : player.volume}
          onChange={(event) => player.setVolume(Number(event.currentTarget.value))}
          aria-label="Громкость"
          style={{ "--range-progress": `${(player.muted ? 0 : player.volume) * 100}%` } as React.CSSProperties}
        />
        <button className="icon-button control-secondary expand-button" type="button" onClick={onExpand} aria-label="Развернуть текущий трек">
          <ArrowsOut />
        </button>
      </div>
    </section>
  );
}
