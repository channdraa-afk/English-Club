import React from 'react';

/**
 * Handcrafted SVG vector kit in the pure EC SMEGA logo palette:
 * Royal Blue (#1d4ed8 / #2563eb), Sky Ribbon (#38bdf8 / #5485c9),
 * Globe Green (#16a34a), Star Yellow (#eab308 / #facc15), Flag Red (#dc2626).
 * Zero external assets, zero emoji font drift across Android/iOS/Windows.
 */

export const EC_LOGO_COLORS = ['#1d4ed8', '#38bdf8', '#16a34a', '#eab308', '#dc2626'] as const;

export const EcStarMark: React.FC<{ className?: string; color?: string }> = ({
  className = 'w-4 h-4',
  color = '#eab308',
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 2.4l2.75 5.95 6.5.75-4.82 4.45 1.3 6.45L12 16.75 6.27 20l1.3-6.45L2.75 9.1l6.5-.75L12 2.4z"
      fill={color}
      stroke={color === '#eab308' ? '#a16207' : color}
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
  </svg>
);

export const EcDivider: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`flex items-center justify-center gap-3 ${className}`} aria-hidden="true">
    <span className="h-[2px] w-14 sm:w-24 rounded-full bg-gradient-to-r from-transparent to-blue-200" />
    <span className="flex items-center gap-1.5">
      <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
      <EcStarMark className="w-4 h-4" />
      <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
    </span>
    <span className="h-[2px] w-14 sm:w-24 rounded-full bg-gradient-to-l from-transparent to-blue-200" />
  </div>
);

export const EcBuntingGarland: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 420 44"
    fill="none"
    preserveAspectRatio="none"
    className={`w-full h-9 sm:h-11 pointer-events-none ${className}`}
    aria-hidden="true"
  >
    <path
      d="M-6 4 Q 105 26 210 14 T 426 4"
      stroke="#bfdbfe"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    {[
      { x: 18, y: 9, fill: '#2563eb', shade: '#1e40af', tilt: 8 },
      { x: 64, y: 15, fill: '#facc15', shade: '#ca8a04', tilt: 4 },
      { x: 112, y: 18, fill: '#16a34a', shade: '#15803d', tilt: -2 },
      { x: 162, y: 17, fill: '#dc2626', shade: '#991b1b', tilt: -5 },
      { x: 210, y: 14, fill: '#38bdf8', shade: '#0284c7', tilt: -3 },
      { x: 258, y: 11, fill: '#eab308', shade: '#a16207', tilt: 2 },
      { x: 306, y: 9, fill: '#2563eb', shade: '#1e40af', tilt: 4 },
      { x: 354, y: 7, fill: '#16a34a', shade: '#15803d', tilt: -1 },
      { x: 398, y: 6, fill: '#dc2626', shade: '#991b1b', tilt: -6 },
    ].map((flag, i) => (
      <g key={i} transform={`translate(${flag.x} ${flag.y}) rotate(${flag.tilt})`}>
        <path d="M-12 0 L12 0 L0 21 Z" fill={flag.fill} />
        <path d="M0 0 L12 0 L0 21 Z" fill={flag.shade} fillOpacity="0.18" />
        <circle cx="-10" cy="0" r="1.4" fill="#ffffff" />
        <circle cx="10" cy="0" r="1.4" fill="#ffffff" />
      </g>
    ))}
  </svg>
);

export const EcFireworkBurst: React.FC<{
  className?: string;
  primary?: string;
  secondary?: string;
}> = ({ className = 'w-14 h-14', primary = '#2563eb', secondary = '#eab308' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <g transform="translate(32 32)">
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) => (
        <g key={deg} transform={`rotate(${deg})`}>
          <line
            x1="0"
            y1={idx % 2 === 0 ? '-10' : '-12'}
            x2="0"
            y2={idx % 2 === 0 ? '-23' : '-19'}
            stroke={idx % 2 === 0 ? primary : secondary}
            strokeWidth={idx % 2 === 0 ? '3' : '2.2'}
            strokeLinecap="round"
          />
          {idx % 2 === 0 && <circle cx="0" cy="-27" r="2.2" fill={secondary} />}
        </g>
      ))}
      <circle r="3.5" fill="#ffffff" stroke={primary} strokeWidth="2" />
    </g>
  </svg>
);

export const EcHeroBackdrop: React.FC = () => (
  <div
    className="hidden sm:block absolute inset-x-0 top-0 max-w-6xl mx-auto h-full pointer-events-none select-none -z-10"
    aria-hidden="true"
  >
    {/* Left: Friendly speech bubble "Hi!" */}
    <div className="absolute left-4 lg:left-8 top-14 opacity-85 animate-float-soft">
      <svg viewBox="0 0 88 72" fill="none" className="w-16 lg:w-20 h-auto drop-shadow-sm">
        <rect x="4" y="8" width="76" height="46" rx="18" fill="#dbeafe" />
        <rect x="4" y="4" width="76" height="46" rx="18" fill="#ffffff" stroke="#93c5fd" strokeWidth="3" />
        <path d="M26 48 L20 62 L40 49" fill="#ffffff" stroke="#93c5fd" strokeWidth="3" strokeLinejoin="round" />
        <path d="M26 47 L39 47" stroke="#ffffff" strokeWidth="4" />
        <text
          x="42"
          y="33"
          textAnchor="middle"
          fontFamily="Nunito, sans-serif"
          fontWeight="900"
          fontSize="18"
          fill="#1d4ed8"
        >
          Hi!
        </text>
      </svg>
    </div>

    {/* Right: Open notebook doodle */}
    <div
      className="absolute right-4 lg:right-8 top-16 opacity-85 animate-float-soft"
      style={{ animationDelay: '0.8s' }}
    >
      <svg viewBox="0 0 88 70" fill="none" className="w-16 lg:w-20 h-auto drop-shadow-sm">
        <rect x="8" y="18" width="72" height="42" rx="10" fill="#bbf7d0" />
        <path
          d="M44 16 C32 10 18 11 12 16 V52 C18 47 32 46 44 52 C56 46 70 47 76 52 V16 C70 11 56 10 44 16Z"
          fill="#ffffff"
          stroke="#16a34a"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <line x1="44" y1="16" x2="44" y2="52" stroke="#16a34a" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="20" y1="26" x2="36" y2="26" stroke="#86efac" strokeWidth="3" strokeLinecap="round" />
        <line x1="20" y1="35" x2="34" y2="35" stroke="#86efac" strokeWidth="3" strokeLinecap="round" />
        <line x1="52" y1="26" x2="68" y2="26" stroke="#93c5fd" strokeWidth="3" strokeLinecap="round" />
        <line x1="52" y1="35" x2="65" y2="35" stroke="#93c5fd" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </div>

    {/* Floating EC Stars */}
    <div className="absolute left-[18%] top-8 animate-twinkle-soft">
      <EcStarMark className="w-5 h-5" color="#eab308" />
    </div>
    <div className="absolute right-[19%] top-10 animate-twinkle-soft" style={{ animationDelay: '1.1s' }}>
      <EcStarMark className="w-4 h-4" color="#38bdf8" />
    </div>
    <div className="absolute left-[12%] top-48 animate-twinkle-soft" style={{ animationDelay: '1.6s' }}>
      <span className="block w-3 h-3 rounded-full bg-red-400/70" />
    </div>
    <div className="absolute right-[11%] top-52 animate-twinkle-soft" style={{ animationDelay: '0.5s' }}>
      <span className="block w-3.5 h-3.5 rounded-full bg-yellow-400/80" />
    </div>
  </div>
);

export type EcFeatureKind = 'mic' | 'bolt' | 'shield' | 'team';

export const EcFeatureIcon: React.FC<{ kind: EcFeatureKind; className?: string }> = ({
  kind,
  className = 'w-11 h-11',
}) => {
  if (kind === 'mic') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
        <rect x="2" y="5" width="44" height="41" rx="14" fill="#93c5fd" />
        <rect x="2" y="2" width="44" height="41" rx="14" fill="#dbeafe" stroke="#2563eb" strokeWidth="2.5" />
        <rect x="18" y="10" width="12" height="18" rx="6" fill="#2563eb" />
        <path d="M13 22a11 11 0 0 0 22 0" stroke="#1e40af" strokeWidth="3" strokeLinecap="round" />
        <line x1="24" y1="33" x2="24" y2="37" stroke="#1e40af" strokeWidth="3" strokeLinecap="round" />
        <line x1="18" y1="37" x2="30" y2="37" stroke="#1e40af" strokeWidth="3" strokeLinecap="round" />
        <circle cx="22" cy="16" r="2" fill="#93c5fd" />
      </svg>
    );
  }
  if (kind === 'bolt') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
        <rect x="2" y="5" width="44" height="41" rx="14" fill="#fde047" />
        <rect x="2" y="2" width="44" height="41" rx="14" fill="#fef9c3" stroke="#ca8a04" strokeWidth="2.5" />
        <path
          d="M27 9L14 26h9l-2 13 13-17h-9l2-13z"
          fill="#eab308"
          stroke="#a16207"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'shield') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
        <rect x="2" y="5" width="44" height="41" rx="14" fill="#86efac" />
        <rect x="2" y="2" width="44" height="41" rx="14" fill="#dcfce7" stroke="#16a34a" strokeWidth="2.5" />
        <path
          d="M24 9l12 4.5V23c0 7.2-5 12.2-12 15-7-2.8-12-7.8-12-15v-9.5L24 9z"
          fill="#16a34a"
          stroke="#15803d"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M19 23.5l3.5 3.5 7-7.5"
          stroke="#ffffff"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="5" width="44" height="41" rx="14" fill="#7dd3fc" />
      <rect x="2" y="2" width="44" height="41" rx="14" fill="#e0f2fe" stroke="#0284c7" strokeWidth="2.5" />
      <circle cx="17.5" cy="18" r="5" fill="#2563eb" />
      <circle cx="30.5" cy="18" r="5" fill="#38bdf8" />
      <path d="M9.5 33c1.5-5.5 4.8-8 8-8s6.5 2.5 8 8" stroke="#1d4ed8" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M22.5 33c1.5-5.5 4.8-8 8-8s6.5 2.5 8 8" stroke="#0284c7" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
};

export const EcMedalIcon: React.FC<{ rank: 1 | 2 | 3; className?: string }> = ({
  rank,
  className = 'w-6 h-6',
}) => {
  const palette =
    rank === 1
      ? { face: '#facc15', rim: '#ca8a04', text: '#713f12', ribbon: '#dc2626' }
      : rank === 2
      ? { face: '#e2e8f0', rim: '#64748b', text: '#334155', ribbon: '#2563eb' }
      : { face: '#fde047', rim: '#a16207', text: '#713f12', ribbon: '#16a34a' };

  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <path d="M8 3h5l2 9H9L8 3z" fill={palette.ribbon} />
      <path d="M20 3h-5l-2 9h6l1-9z" fill={palette.ribbon} fillOpacity="0.82" />
      <circle cx="14" cy="17.5" r="8.5" fill={palette.face} stroke={palette.rim} strokeWidth="2" />
      <text
        x="14"
        y="21"
        textAnchor="middle"
        fontFamily="Nunito, sans-serif"
        fontWeight="900"
        fontSize="10.5"
        fill={palette.text}
      >
        {rank}
      </text>
    </svg>
  );
};

export const EcStreakFlame: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12.6 2.3c.6 3.5-2.1 5.6-2.1 8 0 1.4 1 2.4 2.2 2.4 1.6 0 2.5-1.5 2.5-3.4 2.4 1.9 3.8 4.4 3.8 7 0 3.7-3.1 6.7-7 6.7s-7-3-7-6.7c0-3.3 2.1-6.2 4.4-8.4 1.2-1.1 2.5-2.9 3.2-5.6z"
      fill="#dc2626"
    />
    <path
      d="M12 12.2c1.8 1.5 3.1 3.3 3.1 5.2a3.1 3.1 0 1 1-6.2 0c0-1.9 1.3-3.7 3.1-5.2z"
      fill="#facc15"
    />
  </svg>
);

export const EcAnswerShape: React.FC<{
  shape: 'triangle' | 'diamond' | 'circle' | 'square';
  className?: string;
}> = ({ shape, className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
    {shape === 'triangle' && <path d="M8 2.2L14 13.5H2L8 2.2z" />}
    {shape === 'diamond' && <path d="M8 1.6L14.4 8 8 14.4 1.6 8 8 1.6z" />}
    {shape === 'circle' && <circle cx="8" cy="8" r="5.6" />}
    {shape === 'square' && <rect x="2.5" y="2.5" width="11" height="11" rx="2.2" />}
  </svg>
);

export const EcMoodIcon: React.FC<{
  mood: 'boring' | 'okay' | 'super_fun';
  className?: string;
}> = ({ mood, className = 'w-9 h-9' }) => {
  if (mood === 'boring') {
    return (
      <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <circle cx="20" cy="22" r="15" fill="#cbd5e1" />
        <circle cx="20" cy="19" r="15" fill="#e2e8f0" stroke="#64748b" strokeWidth="2.4" />
        <path d="M12.5 17.5h4.5M23 17.5h4.5" stroke="#334155" strokeWidth="2.4" strokeLinecap="round" />
        <line x1="15" y1="25.5" x2="25" y2="25.5" stroke="#475569" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (mood === 'okay') {
    return (
      <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <circle cx="20" cy="22" r="15" fill="#fde047" />
        <circle cx="20" cy="19" r="15" fill="#fef08a" stroke="#ca8a04" strokeWidth="2.4" />
        <circle cx="14.5" cy="16.5" r="2.2" fill="#713f12" />
        <circle cx="25.5" cy="16.5" r="2.2" fill="#713f12" />
        <path d="M14.5 23.5c2.2 2.4 8.8 2.4 11 0" stroke="#713f12" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <circle cx="20" cy="22" r="15" fill="#86efac" />
      <circle cx="20" cy="19" r="15" fill="#dcfce7" stroke="#16a34a" strokeWidth="2.4" />
      <path d="M12 17c1.2-2.2 3.8-2.2 5 0M23 17c1.2-2.2 3.8-2.2 5 0" stroke="#15803d" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M13.5 22.5c1.5 5 11.5 5 13 0z" fill="#16a34a" stroke="#15803d" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="31" cy="8" r="2.2" fill="#eab308" />
    </svg>
  );
};

export const EcEmptyArt: React.FC<{
  kind: 'holiday' | 'clock';
  className?: string;
}> = ({ kind, className = 'w-14 h-14' }) => {
  if (kind === 'holiday') {
    return (
      <svg viewBox="0 0 56 56" fill="none" className={className} aria-hidden="true">
        <circle cx="28" cy="28" r="24" fill="#fef9c3" stroke="#eab308" strokeWidth="2.5" />
        <circle cx="28" cy="26" r="10" fill="#facc15" stroke="#ca8a04" strokeWidth="2" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <line
            key={deg}
            x1="28"
            y1="11"
            x2="28"
            y2="13.5"
            transform={`rotate(${deg} 28 26)`}
            stroke="#ca8a04"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        ))}
        <path
          d="M12 37c4-3 8-3 12 0s8 3 12 0 8-3 8 0"
          stroke="#0284c7"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 56 56" fill="none" className={className} aria-hidden="true">
      <circle cx="28" cy="28" r="24" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="2.5" />
      <circle cx="28" cy="28" r="14" fill="#ffffff" stroke="#1d4ed8" strokeWidth="3" />
      <path d="M28 19v9.5l6.5 3.5" stroke="#1d4ed8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="28" cy="28" r="2.2" fill="#eab308" />
    </svg>
  );
};

export const EcWaveDivider: React.FC<{
  top?: string;
  bottom?: string;
  flip?: boolean;
}> = ({ top = '#F4F7FC', bottom = '#FFFFFF', flip = false }) => (
  <div
    className="w-full overflow-hidden leading-none -my-px select-none pointer-events-none"
    style={{ backgroundColor: top }}
    aria-hidden="true"
  >
    <svg
      viewBox="0 0 1440 56"
      preserveAspectRatio="none"
      className={`block w-full h-7 sm:h-11 ${flip ? 'scale-x-[-1]' : ''}`}
    >
      <path
        d="M0,28 C240,56 480,0 720,26 C960,52 1200,4 1440,28 L1440,56 L0,56 Z"
        fill={bottom}
      />
    </svg>
  </div>
);

export type EcEventKind = 'stage' | 'camp' | 'award' | 'cake';

export const EcEventBadge: React.FC<{ kind: EcEventKind; className?: string }> = ({
  kind,
  className = 'w-11 h-11',
}) => {
  if (kind === 'stage') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
        <rect x="2" y="5" width="44" height="41" rx="14" fill="#93c5fd" />
        <rect x="2" y="2" width="44" height="41" rx="14" fill="#dbeafe" stroke="#2563eb" strokeWidth="2.4" />
        <path d="M12 12h24v16l-6-4-6 4-6-4-6 4V12z" fill="#2563eb" stroke="#1e40af" strokeWidth="1.8" strokeLinejoin="round" />
        <circle cx="24" cy="20" r="3.2" fill="#facc15" />
        <rect x="10" y="31" width="28" height="4.5" rx="2.2" fill="#1d4ed8" />
      </svg>
    );
  }
  if (kind === 'camp') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
        <rect x="2" y="5" width="44" height="41" rx="14" fill="#86efac" />
        <rect x="2" y="2" width="44" height="41" rx="14" fill="#dcfce7" stroke="#16a34a" strokeWidth="2.4" />
        <path d="M24 11L9 34h30L24 11z" fill="#16a34a" stroke="#15803d" strokeWidth="2" strokeLinejoin="round" />
        <path d="M24 21l-5.5 13h11L24 21z" fill="#fef08a" stroke="#ca8a04" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="35" cy="14" r="3" fill="#facc15" />
      </svg>
    );
  }
  if (kind === 'award') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
        <rect x="2" y="5" width="44" height="41" rx="14" fill="#7dd3fc" />
        <rect x="2" y="2" width="44" height="41" rx="14" fill="#e0f2fe" stroke="#0284c7" strokeWidth="2.4" />
        <path d="M18 27l-3 10 9-4.2L33 37l-3-10" fill="#2563eb" stroke="#1e40af" strokeWidth="1.8" strokeLinejoin="round" />
        <circle cx="24" cy="19" r="9.5" fill="#facc15" stroke="#ca8a04" strokeWidth="2.2" />
        <path d="M24 13.5l1.6 3.3 3.7.5-2.7 2.5.7 3.6-3.3-1.8-3.3 1.8.7-3.6-2.7-2.5 3.7-.5L24 13.5z" fill="#ffffff" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="5" width="44" height="41" rx="14" fill="#fde047" />
      <rect x="2" y="2" width="44" height="41" rx="14" fill="#fef9c3" stroke="#ca8a04" strokeWidth="2.4" />
      <rect x="12" y="23" width="24" height="12" rx="4" fill="#dc2626" stroke="#991b1b" strokeWidth="1.8" />
      <path d="M12 26.5c3 2.5 6 0 9 0s6 2.5 9 0 4.5-1.5 6 0" stroke="#fef9c3" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="22.3" y="14" width="3.4" height="9" rx="1.5" fill="#2563eb" />
      <path d="M24 8.5c1.8 2 2.4 3.4 1.2 4.8a1.7 1.7 0 0 1-2.4 0c-1.2-1.4-.6-2.8 1.2-4.8z" fill="#facc15" stroke="#ca8a04" strokeWidth="1.2" />
    </svg>
  );
};

export const EcEmblemShowcase: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`relative mx-auto w-fit ${className}`}>
    {/* Orbital dashed accent ring */}
    <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-white border-2 border-blue-200 shadow-[0_6px_0_0_#bfdbfe] p-2.5 flex items-center justify-center">
      <svg
        viewBox="0 0 120 120"
        fill="none"
        className="absolute -inset-2.5 w-[calc(100%+20px)] h-[calc(100%+20px)] pointer-events-none"
      >
        <circle
          cx="60"
          cy="60"
          r="56"
          stroke="#93c5fd"
          strokeWidth="2"
          strokeDasharray="6 7"
          strokeLinecap="round"
        />
      </svg>
      <img src="/logo.png" alt="Logo Resmi English Club SMEGA" className="w-full h-full object-contain" />
      <div className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-yellow-100 border-2 border-yellow-400 shadow-[0_2px_0_0_#ca8a04] flex items-center justify-center">
        <EcStarMark className="w-4 h-4" />
      </div>
    </div>
  </div>
);
