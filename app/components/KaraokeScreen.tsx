"use client";

import { CaretDown, FileText, Pause, PencilSimple, Play, SkipBack, SkipForward } from "@phosphor-icons/react";
import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef } from "react";
import { activeLyricIndex } from "../music/lyrics";
import { formatDuration } from "../music/importer";
import type { Track } from "../music/types";
import type { AuralisPlayer } from "../music/useAuralisPlayer";

interface KaraokeScreenProps {
  track: Track;
  player: AuralisPlayer;
  onClose: () => void;
  onEdit: () => void;
}

export function KaraokeScreen({ track, player, onClose, onEdit }: KaraokeScreenProps) {
  const lines = useMemo(() => track.lyrics ?? [], [track.lyrics]);
  const active = useMemo(() => activeLyricIndex(lines, player.currentTime), [lines, player.currentTime]);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const activeLine = lineRefs.current[active];
    if (!activeLine) return;
    const reduced = document.documentElement.dataset.reduceMotion === "true"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    activeLine.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
  }, [active]);

  const style = {
    "--karaoke-color": "var(--accent)",
    "--karaoke-cover": track.cover ? `url(${track.cover})` : "none",
  } as CSSProperties;

  return (
    <section className="karaoke-screen" style={style} role="dialog" aria-modal="true" aria-label={`Караоке: ${track.title}`}>
      <div className="karaoke-ambient" aria-hidden="true" />
      <header className="karaoke-header">
        <button className="karaoke-icon-button" type="button" onClick={onClose} aria-label="Закрыть караоке">
          <CaretDown />
        </button>
        <div>
          <strong>{track.title}</strong>
          <span>{track.artist}</span>
        </div>
        <button className="karaoke-icon-button" type="button" onClick={onEdit} aria-label="Редактировать текст песни">
          <PencilSimple />
        </button>
      </header>

      {lines.length ? (
        <div className="karaoke-lines" role="list" aria-label="Текст песни">
          {lines.map((line, index) => (
            <button
              className={`karaoke-line ${index === active ? "is-active" : ""} ${index < active ? "is-past" : ""}`}
              key={`${line.time}-${index}`}
              ref={(node) => { lineRefs.current[index] = node; }}
              type="button"
              onClick={() => player.seek(line.time)}
              role="listitem"
              aria-current={index === active ? "true" : undefined}
              aria-label={`${formatDuration(line.time)} — ${line.text}`}
            >
              {line.text}
            </button>
          ))}
          <div className="karaoke-scroll-tail" aria-hidden="true" />
        </div>
      ) : (
        <div className="karaoke-empty">
          <FileText weight="duotone" />
          <strong>Текст ещё не добавлен</strong>
          <p>Вставьте обычный текст или загрузите LRC для точной подсветки строк.</p>
          <button className="button karaoke-light-button" type="button" onClick={onEdit}><PencilSimple /> Добавить текст</button>
        </div>
      )}

      <footer className="karaoke-player">
        <div className="karaoke-progress">
          <input
            className="range karaoke-range"
            type="range"
            min="0"
            max={Math.max(1, player.duration)}
            value={Math.min(player.currentTime, player.duration || 0)}
            step="0.1"
            onChange={(event) => player.seek(Number(event.currentTarget.value))}
            aria-label="Позиция воспроизведения"
            style={{ "--range-progress": `${player.duration ? player.currentTime / player.duration * 100 : 0}%` } as CSSProperties}
          />
          <span><i>{formatDuration(player.currentTime)}</i><i>-{formatDuration(Math.max(0, player.duration - player.currentTime))}</i></span>
        </div>
        <div className="karaoke-controls">
          <button type="button" onClick={player.previous} aria-label="Предыдущий трек"><SkipBack weight="fill" /></button>
          <button className="karaoke-play" type="button" onClick={player.togglePlay} aria-label={player.isPlaying ? "Пауза" : "Воспроизвести"}>
            {player.isPlaying ? <Pause weight="fill" /> : <Play weight="fill" />}
          </button>
          <button type="button" onClick={player.next} aria-label="Следующий трек"><SkipForward weight="fill" /></button>
        </div>
      </footer>
    </section>
  );
}
