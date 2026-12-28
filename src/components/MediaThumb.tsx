import {useState} from 'react';
import type {EditorialArtworkKind} from '../data/program';

interface MediaThumbProps {
  src?: string;
  alt: string;
  title: string;
  editorialArt?: EditorialArtworkKind;
  className?: string;
  imgClassName?: string;
}

function EditorialSvgArt({kind, title}: {kind: EditorialArtworkKind; title: string}) {
  if (kind === 'acoustics') {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-[#141E26] via-[#0F161C] to-[#1D1B12]">
        <svg
          viewBox="0 0 640 360"
          className="h-full w-full opacity-90"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="acWave" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F2B705" stopOpacity="0.15" />
              <stop offset="50%" stopColor="#F2B705" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#6B8E9B" stopOpacity="0.2" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <path
              key={idx}
              d={`M -20 ${130 + idx * 18} Q 140 ${70 + idx * 24}, 320 ${180 + Math.sin(idx) * 28} T 660 ${150 + idx * 15}`}
              fill="none"
              stroke="url(#acWave)"
              strokeWidth={idx === 3 ? 2.5 : 1.2}
              opacity={0.95 - idx * 0.1}
            />
          ))}
          <circle cx="320" cy="180" r="64" fill="none" stroke="#E8EDF2" strokeOpacity="0.12" strokeWidth="1" />
          <circle cx="320" cy="180" r="110" fill="none" stroke="#E8EDF2" strokeOpacity="0.06" strokeWidth="1" />
        </svg>
        <div className="pointer-events-none absolute inset-x-6 bottom-6">
          <p className="font-mono text-xs tracking-wider text-[#F2B705]">Audio-Dokumentation</p>
          <p className="mt-1 font-display text-lg font-semibold text-[#E8EDF2]">{title}</p>
        </div>
      </div>
    );
  }

  if (kind === 'compass') {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-[#121A1F] via-[#152028] to-[#0D1115]">
        <svg
          viewBox="0 0 640 360"
          className="h-full w-full"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <g stroke="#E8EDF2" strokeOpacity="0.08" strokeWidth="1" fill="none">
            <line x1="0" y1="90" x2="640" y2="90" />
            <line x1="0" y1="180" x2="640" y2="180" />
            <line x1="0" y1="270" x2="640" y2="270" />
            <line x1="160" y1="0" x2="160" y2="360" />
            <line x1="320" y1="0" x2="320" y2="360" />
            <line x1="480" y1="0" x2="480" y2="360" />
          </g>
          <path
            d="M 85 255 C 185 215, 250 115, 365 135 C 455 150, 505 110, 560 72"
            fill="none"
            stroke="#F2B705"
            strokeWidth="2.5"
            strokeDasharray="6 6"
          />
          <circle cx="85" cy="255" r="5" fill="#F2B705" />
          <circle cx="365" cy="135" r="4" fill="#E8EDF2" />
          <circle cx="560" cy="72" r="5" fill="#F2B705" />
          <circle cx="365" cy="135" r="24" fill="none" stroke="#F2B705" strokeOpacity="0.3" strokeWidth="1.2" />
          <circle cx="365" cy="135" r="52" fill="none" stroke="#E8EDF2" strokeOpacity="0.09" strokeWidth="1" />
        </svg>
        <div className="pointer-events-none absolute inset-x-6 bottom-6">
          <p className="font-mono text-xs tracking-wider text-[#F2B705]">Routen &amp; Rastplätze</p>
          <p className="mt-1 font-display text-lg font-semibold text-[#E8EDF2]">{title}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-b from-[#0E1820] via-[#13222B] to-[#0B0E11]">
      <svg
        viewBox="0 0 640 360"
        className="h-full w-full"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {[24, 52, 86, 128, 178, 236].map((rx, idx) => (
          <ellipse
            key={rx}
            cx="320"
            cy="176"
            rx={rx}
            ry={rx * 0.36}
            fill="none"
            stroke={idx < 2 ? '#F2B705' : '#98A4B3'}
            strokeOpacity={0.55 - idx * 0.08}
            strokeWidth={idx === 0 ? 1.8 : 1.1}
          />
        ))}
        <circle cx="320" cy="176" r="4" fill="#F2B705" opacity="0.85" />
      </svg>
      <div className="pointer-events-none absolute inset-x-6 bottom-6">
        <p className="font-mono text-xs tracking-wider text-[#F2B705]">Ruhekanal</p>
        <p className="mt-1 font-display text-lg font-semibold text-[#E8EDF2]">{title}</p>
      </div>
    </div>
  );
}

export function MediaThumb({
  src,
  alt,
  title,
  editorialArt,
  className = '',
  imgClassName = '',
}: MediaThumbProps) {
  const [failed, setFailed] = useState(false);

  if ((!src || failed) && editorialArt) {
    return (
      <div className={`overflow-hidden ${className}`}>
        <EditorialSvgArt kind={editorialArt} title={title} />
      </div>
    );
  }

  if (!src || failed) {
    return (
      <div
        className={`flex items-end bg-gradient-to-br from-[#19222C] via-[#13181E] to-[#0B0E11] p-6 ${className}`}
      >
        <p className="font-display text-lg font-semibold text-[#E8EDF2]">{title}</p>
      </div>
    );
  }

  return (
    <div className={`overflow-hidden bg-[#13181E] ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover ${imgClassName}`}
      />
    </div>
  );
}
