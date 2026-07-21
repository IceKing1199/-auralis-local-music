"use client";

import {
  DotsSixVertical,
  Heart,
  ListPlus,
  MusicNotesPlus,
  Pause,
  PencilSimple,
  Play,
  Trash,
} from "@phosphor-icons/react";
import type { Track } from "../music/types";
import type { AuralisPlayer } from "../music/useAuralisPlayer";
import { formatDuration } from "../music/importer";
import { Artwork } from "./Artwork";

interface TrackListProps {
  tracks: Track[];
  player: AuralisPlayer;
  contextIds?: string[];
  onToggleFavorite: (id: string) => void;
  onAddToPlaylist: (track: Track) => void;
  onEdit?: (track: Track) => void;
  onDelete?: (track: Track) => void;
  onMove?: (from: number, to: number) => void;
  emptyTitle?: string;
  emptyText?: string;
}

export function TrackList({
  tracks,
  player,
  contextIds = tracks.map((track) => track.id),
  onToggleFavorite,
  onAddToPlaylist,
  onEdit,
  onDelete,
  onMove,
  emptyTitle = "Здесь пока пусто",
  emptyText = "Импортируйте музыку или выберите другой раздел.",
}: TrackListProps) {
  if (!tracks.length) {
    return (
      <div className="empty-state">
        <MusicNotesPlus weight="duotone" />
        <strong>{emptyTitle}</strong>
        <p>{emptyText}</p>
      </div>
    );
  }

  return (
    <div className="track-table" role="table" aria-label="Список треков">
      <div className="track-table-head" role="row">
        <span>#</span>
        <span>Название</span>
        <span>Альбом</span>
        <span>Жанр</span>
        <span>Время</span>
        <span aria-hidden="true" />
      </div>
      {tracks.map((track, index) => {
        const isCurrent = track.id === player.currentTrackId;
        return (
          <div
            className={`track-row ${isCurrent ? "is-current" : ""}`}
            role="row"
            key={track.id}
            draggable={Boolean(onMove)}
            onDragStart={(event) => onMove && event.dataTransfer.setData("text/track-index", String(index))}
            onDragOver={(event) => onMove && event.preventDefault()}
            onDrop={(event) => {
              if (!onMove) return;
              event.preventDefault();
              const from = Number(event.dataTransfer.getData("text/track-index"));
              if (Number.isFinite(from)) onMove(from, index);
            }}
          >
            <div className="track-index" role="cell">
              {onMove ? <DotsSixVertical className="drag-handle" aria-hidden="true" /> : <span>{index + 1}</span>}
              <button
                className="row-play"
                type="button"
                onClick={() => isCurrent ? player.togglePlay() : player.playTrack(track.id, contextIds)}
                aria-label={isCurrent && player.isPlaying ? `Пауза ${track.title}` : `Воспроизвести ${track.title}`}
              >
                {isCurrent && player.isPlaying ? <Pause weight="fill" /> : <Play weight="fill" />}
              </button>
            </div>
            <button className="track-identity" type="button" onClick={() => player.playTrack(track.id, contextIds)} role="cell">
              <Artwork src={track.cover} alt={track.album} className="track-art" />
              <span>
                <strong>{track.title}</strong>
                <small>{track.artist}</small>
              </span>
            </button>
            <span className="track-album" role="cell">{track.album}</span>
            <span className="track-genre" role="cell">{track.genre}</span>
            <span className="track-time" role="cell">{formatDuration(track.duration)}</span>
            <div className="track-actions" role="cell">
              <button className={`icon-button ${track.favorite ? "is-active" : ""}`} type="button" onClick={() => onToggleFavorite(track.id)} aria-label={track.favorite ? "Убрать из любимых" : "Добавить в любимые"} aria-pressed={track.favorite}>
                <Heart weight={track.favorite ? "fill" : "regular"} />
              </button>
              <button className="icon-button" type="button" onClick={() => player.addToQueue(track.id)} aria-label="Добавить в очередь">
                <ListPlus />
              </button>
              <button className="icon-button" type="button" onClick={() => onAddToPlaylist(track)} aria-label="Добавить в плейлист">
                <MusicNotesPlus />
              </button>
              {onEdit && (
                <button className="icon-button track-edit-button" type="button" onClick={() => onEdit(track)} aria-label={`Изменить обложку и текст песни ${track.title}`} title="Обложка и текст">
                  <PencilSimple />
                </button>
              )}
              {onDelete && (
                <button
                  className="icon-button icon-button--danger"
                  type="button"
                  onClick={() => onDelete(track)}
                  aria-label={`Удалить ${track.title} из медиатеки`}
                  title="Удалить из медиатеки"
                >
                  <Trash />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
