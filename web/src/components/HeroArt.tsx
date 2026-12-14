/** Decorative glass shield and flowing ribbons for the dashboard hero banner. */
export function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 520 220" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <defs>
        <linearGradient id="hRibbon" x1="0" x2="1">
          <stop offset="0" stopColor="#7c8cff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#9aa8ff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#c4b5fd" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hFace1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c7d2fe" stopOpacity="0.95" />
          <stop offset="1" stopColor="#6366f1" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id="hFace2" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a78bfa" stopOpacity="0.85" />
          <stop offset="1" stopColor="#3b4bd8" stopOpacity="0.45" />
        </linearGradient>
        <radialGradient id="hGlow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#818cf8" stopOpacity="0.7" />
          <stop offset="1" stopColor="#818cf8" stopOpacity="0" />
        </radialGradient>
        <filter id="hBlur"><feGaussianBlur stdDeviation="0.6" /></filter>
      </defs>
      <circle cx="270" cy="110" r="120" fill="url(#hGlow)" />
      <path d="M-20 170 C 120 60, 260 240, 540 40" stroke="url(#hRibbon)" strokeWidth="46" fill="none" opacity="0.5" />
      <path d="M-20 200 C 140 90, 300 250, 540 80" stroke="url(#hRibbon)" strokeWidth="2" fill="none" />
      <path d="M-20 140 C 150 40, 280 210, 540 10" stroke="url(#hRibbon)" strokeWidth="1.5" fill="none" />
      {/* Faceted glass shield */}
      <g transform="translate(205 28)" filter="url(#hBlur)">
        <path d="M65 0 L130 24 L130 86 C130 128 102 156 65 170 C28 156 0 128 0 86 L0 24 Z" fill="url(#hFace2)" />
        <path d="M65 0 L130 24 L130 86 C130 128 102 156 65 170 Z" fill="url(#hFace1)" opacity="0.75" />
        <path d="M65 0 L130 24 L130 86 C130 128 102 156 65 170 C28 156 0 128 0 86 L0 24 Z" fill="none" stroke="#e0e7ff" strokeOpacity="0.7" strokeWidth="1.5" />
        <path d="M28 88 h22 l10 -22 l16 42 l10 -20 h24" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g transform="translate(330 120) rotate(14)" opacity="0.8">
        <rect width="46" height="46" rx="8" fill="url(#hFace1)" stroke="#e0e7ff" strokeOpacity="0.6" />
      </g>
      <g transform="translate(176 40) rotate(-18)" opacity="0.55">
        <rect width="28" height="28" rx="6" fill="url(#hFace2)" stroke="#e0e7ff" strokeOpacity="0.5" />
      </g>
    </svg>
  );
}
