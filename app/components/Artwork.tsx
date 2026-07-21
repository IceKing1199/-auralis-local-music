"use client";

import { MusicNotes } from "@phosphor-icons/react";

interface ArtworkProps {
  src?: string;
  alt: string;
  className?: string;
}

export function Artwork({ src, alt, className = "" }: ArtworkProps) {
  // Local object URLs and embedded tag artwork cannot be routed through next/image.
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img className={`artwork ${className}`} src={src} alt={alt} draggable={false} />;
  return (
    <div className={`artwork artwork--empty ${className}`} role="img" aria-label={`Обложка отсутствует: ${alt}`}>
      <MusicNotes weight="duotone" aria-hidden="true" />
    </div>
  );
}
