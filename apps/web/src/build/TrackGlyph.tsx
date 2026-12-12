import { iconOf, type Track, type TrackIcon } from '@padlab/model';

/** 24 × 24 line drawings, round caps, in the track's family colour (Windows C18 TrackIcons). */
const DRAW: Record<TrackIcon, JSX.Element> = {
  kick: (
    <>
      <circle cx="12" cy="11" r="8" />
      <circle cx="12" cy="11" r="3" />
      <path d="M6 17l-2 5M18 17l2 5" />
    </>
  ),
  snare: (
    <>
      <ellipse cx="12" cy="11" rx="8" ry="3" />
      <path d="M4 11v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7M7 2l5 6M17 2l-5 6" />
    </>
  ),
  hat: (
    <>
      <path d="M3 8c2-3 16-3 18 0zM3 11c2 3 16 3 18 0z" />
      <path d="M12 13v8M8 22h8" />
    </>
  ),
  cymbal: (
    <>
      <ellipse cx="12" cy="7" rx="10" ry="2.5" transform="rotate(-10 12 7)" />
      <path d="M12 9v12M8 22h8" />
    </>
  ),
  perc: (
    <>
      <ellipse cx="12" cy="4" rx="5" ry="1.6" />
      <path d="M7 4l1.5 17h7L17 4M8 10h8" />
    </>
  ),
  sub: (
    <>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <circle cx="12" cy="14" r="5" />
      <circle cx="12" cy="14" r="1.5" />
      <circle cx="12" cy="6" r="1.5" />
    </>
  ),
  bass: (
    <>
      <path d="M5 9a5 5 0 1 1 7.5 4.3C10 15 7 17.5 4 19" />
      <circle cx="6.5" cy="9.5" r="1.6" fill="currentColor" />
      <circle cx="18" cy="7.5" r="1" fill="currentColor" />
      <circle cx="18" cy="12.5" r="1" fill="currentColor" />
    </>
  ),
  piano: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="1.5" />
      <path d="M7 13v6M12 13v6M17 13v6" />
      <path d="M6 5v8M8 5v8M11 5v8M13 5v8M16 5v8M18 5v8" strokeWidth="2.4" />
    </>
  ),
  organ: <path d="M3 21h18M5 21V10M9 21V6M12 21V3M15 21V6M19 21V10M4 14h2M8 11h2M11 8h2M14 11h2M18 14h2" />,
  guitar: (
    <>
      <circle cx="9" cy="15" r="6" />
      <circle cx="9" cy="15" r="1.6" />
      <path d="M13 11l8-8M19 3l2 2" />
    </>
  ),
  strings: (
    <>
      <path d="M12 2v5M10 7h4c0 2-1.5 3 0 5s2.5 3.5 1.5 6.5c-.8 2.6-6.2 2.6-7 0C7.5 15.5 8.5 14 10 12s0-3 0-5z" />
      <path d="M3 20L21 9" />
    </>
  ),
  voice: (
    <>
      <rect x="9" y="2" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" />
    </>
  ),
  brass: (
    <>
      <path d="M2 12h10M6 9v3M9 9v3" />
      <path d="M12 10h2l7-5v14l-7-5h-2z" />
    </>
  ),
  wind: (
    <>
      <path d="M5 21l-2-2L17 5l2 2z" />
      <path d="M19 5l2-2" />
      <circle cx="10" cy="14" r=".8" fill="currentColor" />
      <circle cx="12.5" cy="11.5" r=".8" fill="currentColor" />
      <circle cx="15" cy="9" r=".8" fill="currentColor" />
    </>
  ),
  bells: (
    <>
      <path d="M6 17v-6a6 6 0 0 1 12 0v6l2 2H4z" />
      <path d="M10 21a2 2 0 0 0 4 0M12 3V2" />
    </>
  ),
  synth: <path d="M2 16l5-8v8l5-8v8l5-8v8l5-8" />,
  fx: (
    <>
      <path d="M3 20C12 20 15 14 20 5" />
      <path d="M15 5h5v5" />
      <path d="M5 4v4M3 6h4" />
    </>
  ),
  note: (
    <>
      <circle cx="8" cy="18" r="3" fill="currentColor" />
      <path d="M11 18V3l7 3" />
    </>
  ),
};

/** The picture of a track's sound, for a strip beside its name. Decorative: the name says it in words. */
export function TrackGlyph({ t, size = 20 }: { t: Track; size?: number }) {
  return (
    <svg
      className="tglyph"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {DRAW[iconOf(t)]}
    </svg>
  );
}
