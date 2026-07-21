import type { LyricLine, LyricsMode } from "./types";

const timestampPattern = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const offsetPattern = /^\[offset:([+-]?\d+)\]$/i;
const metadataPattern = /^\[(ar|al|ti|au|by|re|ve|length):/i;

function fractionToSeconds(value?: string) {
  if (!value) return 0;
  return Number(value) / 10 ** value.length;
}

export function parseLyrics(source: string, duration: number): { lines: LyricLine[]; mode: LyricsMode } {
  const rows = source.replace(/\r\n?/g, "\n").split("\n");
  const timed: LyricLine[] = [];
  const plain: string[] = [];
  let offsetMs = 0;

  for (const rawRow of rows) {
    const row = rawRow.trim();
    if (!row) continue;
    const offsetMatch = row.match(offsetPattern);
    if (offsetMatch) {
      offsetMs = Number(offsetMatch[1]) || 0;
      continue;
    }
    if (metadataPattern.test(row)) continue;

    const timestamps = Array.from(row.matchAll(timestampPattern));
    const text = row.replace(timestampPattern, "").trim();
    if (timestamps.length && text) {
      timestamps.forEach((match) => {
        const minutes = Number(match[1]);
        const seconds = Number(match[2]);
        const fraction = fractionToSeconds(match[3]);
        timed.push({ time: Math.max(0, minutes * 60 + seconds + fraction), text });
      });
    } else if (!timestamps.length) {
      plain.push(row);
    }
  }

  if (timed.length) {
    const offset = offsetMs / 1000;
    return {
      mode: "lrc",
      lines: timed
        .map((line) => ({ ...line, time: Math.max(0, line.time + offset) }))
        .sort((a, b) => a.time - b.time),
    };
  }

  const usableDuration = Number.isFinite(duration) && duration > 0 ? duration : Math.max(plain.length * 4, 1);
  const interval = usableDuration / Math.max(plain.length, 1);
  return {
    mode: "auto",
    lines: plain.map((text, index) => ({ time: Math.max(0, index * interval), text })),
  };
}

export function activeLyricIndex(lines: LyricLine[], currentTime: number) {
  if (!lines.length) return -1;
  let active = 0;
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].time > currentTime + 0.08) break;
    active = index;
  }
  return active;
}

export function lyricsPreview(lines: LyricLine[], currentTime: number, count = 5) {
  if (!lines.length) return { start: 0, active: -1, lines: [] as LyricLine[] };
  const active = activeLyricIndex(lines, currentTime);
  const start = Math.max(0, Math.min(active - 1, Math.max(0, lines.length - count)));
  return { start, active, lines: lines.slice(start, start + count) };
}
