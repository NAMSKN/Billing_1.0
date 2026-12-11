import { useId } from 'react';

/**
 * The Lekka mark: three palm-leaf strips strung on a maroon cord. Same artwork as
 * build/icons/lekka-mark.svg (which also produces the app icon).
 */
export function LekkaMark({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const strip = `lk-strip-${uid}`;
  const knot = `lk-knot-${uid}`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      viewBox="0 0 48 48"
      className={className}
    >
      <defs>
        <linearGradient id={strip} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#F7E3B5" />
          <stop offset="1" stopColor="#D9A85B" />
        </linearGradient>
        <linearGradient id={knot} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#A3214A" />
          <stop offset="1" stopColor="#5C0F26" />
        </linearGradient>
      </defs>
      {[
        { y: 13, angle: -2.5 },
        { y: 22, angle: 0 },
        { y: 31, angle: 2.5 },
      ].map(({ y, angle }) => (
        <g key={y} transform={`rotate(${angle} 13 ${y + 3.5})`}>
          <rect x="6" y={y} width="36" height="7" rx="3.5" fill={`url(#${strip})`} />
          <path
            d={`M19 ${y + 2.6}h18M19 ${y + 4.4}h13`}
            stroke="#8A5A1C"
            strokeWidth=".7"
            opacity=".55"
            strokeLinecap="round"
          />
          <circle cx="13" cy={y + 3.5} r="1.3" fill="#5C3A12" opacity=".6" />
        </g>
      ))}
      <path d="M13 9.5V40" stroke="#8E1B3A" strokeWidth="2" strokeLinecap="round" />
      <circle cx="13" cy="41.5" r="2.6" fill={`url(#${knot})`} />
      <path
        d="M11.2 43.6l-1.6 3.2M14.8 43.6l1.6 3.2"
        stroke={`url(#${knot})`}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
