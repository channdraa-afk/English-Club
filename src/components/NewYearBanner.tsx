import React, { useEffect, useState } from 'react';
import { PartyPopper } from 'lucide-react';
import confetti from 'canvas-confetti';
import { sound } from '../lib/audio';
import { EC_LOGO_COLORS, EcBuntingGarland, EcFireworkBurst, EcStarMark } from './EcVectors';

// Seasonal window in WIB (+07:00): auto-hides after 7 Jan 2027 without manual cleanup.
const SHOW_FROM_MS = Date.parse('2026-12-20T00:00:00+07:00');
const TARGET_2027_MS = Date.parse('2027-01-01T00:00:00+07:00');
const SHOW_UNTIL_MS = Date.parse('2027-01-07T23:59:59+07:00');

interface CountdownParts {
  isNewYear: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function getCountdownParts(nowMs: number): CountdownParts {
  const diff = TARGET_2027_MS - nowMs;
  if (diff <= 0) {
    return { isNewYear: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSec = Math.floor(diff / 1000);
  return {
    isNewYear: false,
    days: Math.floor(totalSec / 86400),
    hours: Math.floor((totalSec % 86400) / 3600),
    minutes: Math.floor((totalSec % 3600) / 60),
    seconds: totalSec % 60,
  };
}

export const NewYearBanner: React.FC = () => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const now = Date.now();
    if (now < SHOW_FROM_MS || now > SHOW_UNTIL_MS) {
      return;
    }
    const timer = window.setInterval(() => {
      const next = Date.now();
      setNowMs(next);
      if (next > SHOW_UNTIL_MS) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (nowMs < SHOW_FROM_MS || nowMs > SHOW_UNTIL_MS) {
    return null;
  }

  const parts = getCountdownParts(nowMs);

  const handleCelebrate = () => {
    sound.playSuccess();
    confetti({
      particleCount: 70,
      spread: 72,
      origin: { y: 0.55 },
      colors: [...EC_LOGO_COLORS],
    });
  };

  const tiles = [
    { label: 'Hari', value: parts.days, style: 'bg-blue-50 border-blue-200 text-blue-700 shadow-[0_3px_0_0_#bfdbfe]' },
    { label: 'Jam', value: parts.hours, style: 'bg-sky-50 border-sky-200 text-sky-700 shadow-[0_3px_0_0_#bae6fd]' },
    { label: 'Menit', value: parts.minutes, style: 'bg-green-50 border-green-200 text-green-700 shadow-[0_3px_0_0_#bbf7d0]' },
    { label: 'Detik', value: parts.seconds, style: 'bg-yellow-50 border-yellow-300 text-yellow-800 shadow-[0_3px_0_0_#fde047]' },
  ];

  return (
    <div className="pt-6 max-w-2xl mx-auto">
      <div className="relative overflow-hidden rounded-3xl bg-white bg-ec-dots border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] px-4 pt-9 pb-5 sm:px-6 sm:pt-11 sm:pb-6">
        <EcBuntingGarland className="absolute top-0 left-0 right-0" />

        <div className="hidden sm:block absolute -left-3 -bottom-3 opacity-80 animate-twinkle-soft">
          <EcFireworkBurst className="w-16 h-16" primary="#2563eb" secondary="#eab308" />
        </div>
        <div
          className="hidden sm:block absolute -right-3 -bottom-3 opacity-80 animate-twinkle-soft"
          style={{ animationDelay: '0.9s' }}
        >
          <EcFireworkBurst className="w-16 h-16" primary="#dc2626" secondary="#38bdf8" />
        </div>

        <div className="relative z-10 space-y-3.5 text-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-yellow-50 border border-yellow-300 text-yellow-900 text-[11px] font-black">
            <EcStarMark className="w-3.5 h-3.5" />
            <span>{parts.isNewYear ? 'Selamat Tahun Baru 2027' : 'Menuju Tahun Baru 2027'}</span>
            <EcStarMark className="w-3.5 h-3.5" color="#38bdf8" />
          </div>

          {parts.isNewYear ? (
            <div className="space-y-3">
              <p className="text-lg sm:text-2xl font-black text-[#262626] tracking-tight">
                Happy New Year 2027, EC SMEGA!
              </p>
              <p className="text-xs sm:text-sm font-bold text-slate-600 max-w-md mx-auto">
                Semangat baru, kosakata baru, dan lebih berani speaking bareng di tahun ini.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2 sm:gap-3 max-w-md mx-auto">
              {tiles.map((t) => (
                <div
                  key={t.label}
                  className={`rounded-2xl border-2 px-1.5 py-2.5 sm:py-3 ${t.style}`}
                >
                  <div className="text-xl sm:text-3xl font-black tabular-nums leading-none">
                    {String(t.value).padStart(2, '0')}
                  </div>
                  <div className="mt-1 text-[10px] sm:text-[11px] font-extrabold opacity-80">
                    {t.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleCelebrate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-[#262626] text-xs font-black border-2 border-yellow-600 shadow-[0_3px_0_0_#a16207] active:translate-y-0.5 active:shadow-none transition-[transform,box-shadow,background-color] cursor-pointer"
          >
            <PartyPopper className="w-3.5 h-3.5" />
            <span>{parts.isNewYear ? 'Ledakkan Konfeti!' : 'Percik Semangat 2027'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
