"use client";

import { DotsSixVertical, ListBullets, Play, Trash, X } from "@phosphor-icons/react";
import type { Track } from "../music/types";
import type { AuralisPlayer } from "../music/useAuralisPlayer";
import { formatDuration } from "../music/importer";
import { Artwork } from "./Artwork";

interface QueuePanelProps {
  player: AuralisPlayer;
  tracks: Track[];
  mobile?: boolean;
  onClose?: () => void;
}

export function QueuePanel({ player, tracks, mobile, onClose }: QueuePanelProps) {
  const queuedTracks = player.queue.map((id) => tracks.find((track) => track.id === id)).filter(Boolean) as Track[];

  return (
    <aside className={mobile ? "queue-panel queue-panel--mobile" : "queue-panel"} aria-label="Очередь воспроизведения">
      <div className="panel-heading">
        <div>
          <span className="eyebrow"><ListBullets weight="bold" /> Очередь</span>
          <p>{queuedTracks.length} {queuedTracks.length === 1 ? "трек" : "треков"}</p>
        </div>
        <div className="panel-actions">
          <button className="text-button" type="button" onClick={() => player.setQueue(player.currentTrackId ? [player.currentTrackId] : [])} disabled={!queuedTracks.length}>
            Очистить
          </button>
          {onClose && (
            <button className="icon-button" type="button" onClick={onClose} aria-label="Закрыть очередь"><X /></button>
          )}
        </div>
      </div>

      <div className="queue-list">
        {queuedTracks.length ? queuedTracks.map((track, index) => (
          <div
            className={`queue-row ${track.id === player.currentTrackId ? "is-current" : ""}`}
            key={`${track.id}-${index}`}
            draggable
            onDragStart={(event) => event.dataTransfer.setData("text/queue-index", String(index))}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const from = Number(event.dataTransfer.getData("text/queue-index"));
              if (Number.isFinite(from)) player.moveQueueItem(from, index);
            }}
          >
            <DotsSixVertical className="drag-handle" aria-hidden="true" />
            <button className="queue-track-button" type="button" onClick={() => player.playTrack(track.id)} aria-label={`Воспроизвести ${track.title}`}>
              <span className="queue-art-wrap">
                <Artwork src={track.cover} alt={track.album} className="queue-art" />
                <Play className="queue-play-icon" weight="fill" />
              </span>
              <span className="queue-copy">
                <strong>{track.title}</strong>
                <span>{track.artist}</span>
              </span>
              <span className="queue-duration">{formatDuration(track.duration)}</span>
            </button>
            <button className="icon-button queue-remove" type="button" onClick={() => player.removeFromQueue(track.id)} aria-label={`Удалить ${track.title} из очереди`}>
              <Trash />
            </button>
          </div>
        )) : (
          <div className="empty-state empty-state--compact">
            <ListBullets weight="duotone" />
            <strong>Очередь пуста</strong>
            <p>Добавьте треки из медиатеки.</p>
          </div>
        )}
      </div>
    </aside>
  );
}
