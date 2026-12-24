import React, { useState } from 'react';
import { Shield, UserPlus, Home } from 'lucide-react';
import { sound } from '../lib/audio';

interface NavbarProps {
  activeMeetingTitle?: string;
  isMeetingActive: boolean;
  onOpenMentor: () => void;
  onOpenRegister: () => void;
  isRegistrationOpen: boolean;
  isMentorLoggedIn: boolean;
  currentView: 'student' | 'mentor' | 'landing' | 'arena';
  onSwitchView: (view: 'student' | 'mentor' | 'landing' | 'arena') => void;
  onGoHome?: () => void;
  hasActiveQuiz?: boolean;
  onOpenArena?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeMeetingTitle,
  isMeetingActive,
  onOpenMentor,
  onOpenRegister,
  isRegistrationOpen,
  isMentorLoggedIn,
  currentView,
  onSwitchView,
  onGoHome,
  hasActiveQuiz,
  onOpenArena,
}) => {
  const [tapCount, setTapCount] = useState(0);

  // Secret 5-tap on the logo or direct button
  const handleLogoTap = () => {
    sound.playPop();
    const nextTap = tapCount + 1;
    if (nextTap >= 5) {
      setTapCount(0);
      onOpenMentor();
    } else {
      setTapCount(nextTap);
      setTimeout(() => setTapCount(0), 3000);
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-slate-200/90">
      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
        {/* Bilingual Brand Wordmark */}
        <div
          onClick={handleLogoTap}
          className="flex items-center gap-2.5 cursor-pointer select-none group min-w-0"
          title="English Club SMEGA"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-0.5 overflow-hidden shrink-0 transition-transform duration-150 group-active:scale-95">
            <img src="/logo.png" alt="EC SMEGA Logo" className="w-full h-full object-contain" />
          </div>
          <div className="min-w-0 leading-none">
            <div className="flex items-baseline gap-1.5">
              <span className="font-display font-bold text-[#262626] text-sm sm:text-base tracking-wide whitespace-nowrap">
                ENGLISH CLUB
              </span>
              <span className="hidden sm:inline font-display font-semibold text-blue-700 text-[10px] tracking-widest uppercase">
                SMEGA
              </span>
            </div>
            <p className="text-[10px] text-slate-500 font-semibold truncate mt-0.5 hidden min-[420px]:block">
              SMKN 1 Purbalingga
            </p>
          </div>
        </div>

        {/* Navigation with Editorial Tilted Slash Dividers */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Session Live Status (Desktop) */}
          <div
            className="hidden md:flex items-center gap-1.5 text-xs font-semibold text-slate-600 shrink-0"
            title={activeMeetingTitle ? `Sesi: ${activeMeetingTitle}` : 'Status Sesi English Club'}
          >
            <span className={`w-2 h-2 rounded-full ${isMeetingActive ? 'bg-green-500' : 'bg-slate-300'}`} />
            <span>{isMeetingActive ? 'Open' : 'Closed'}</span>
          </div>

          {onGoHome && (
            <>
              <span className="hidden md:inline-block nav-slash" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  onGoHome();
                }}
                title="Kembali ke Beranda Website Resmi EC SMEGA"
                className="link-sweep flex items-center gap-1.5 px-2 sm:px-1 min-h-[36px] text-xs font-semibold text-[#262626] hover:text-blue-700 transition-colors cursor-pointer"
              >
                <Home className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                <span className="hidden min-[390px]:inline font-display tracking-wide">HOME</span>
              </button>
            </>
          )}

          {(hasActiveQuiz || currentView === 'arena') && onOpenArena && (
            <>
              <span className="hidden md:inline-block nav-slash" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  if (currentView === 'arena') onSwitchView('student');
                  else onOpenArena();
                }}
                title={currentView === 'arena' ? 'Kembali ke Presensi' : 'Masuk Kuis EC Arena'}
                data-active={currentView === 'arena'}
                className="link-sweep flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg bg-yellow-50 border border-yellow-300 text-xs font-bold text-[#262626] hover:bg-yellow-100 transition-colors cursor-pointer"
              >
                <span className="font-display tracking-wide">
                  {currentView === 'arena' ? 'ABSEN' : 'ARENA'}
                </span>
                {hasActiveQuiz && currentView !== 'arena' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
                )}
              </button>
            </>
          )}

          {isRegistrationOpen && currentView === 'student' && (
            <>
              <span className="hidden md:inline-block nav-slash" aria-hidden="true" />
              <button
                onClick={() => {
                  sound.playPop();
                  onOpenRegister();
                }}
                title="Pendaftaran Anggota Baru"
                className="flex items-center gap-1 px-2.5 sm:px-3 min-h-[34px] rounded-lg bg-yellow-100/90 hover:bg-yellow-200/90 text-[#262626] border border-yellow-300 text-xs font-bold transition-colors cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden min-[460px]:inline font-display tracking-wide">JOIN</span>
              </button>
            </>
          )}

          {isMentorLoggedIn && (
            <>
              <span className="hidden md:inline-block nav-slash" aria-hidden="true" />
              <button
                onClick={() => {
                  sound.playPop();
                  onSwitchView(currentView === 'mentor' ? 'student' : 'mentor');
                }}
                title={currentView === 'mentor' ? 'Pindah ke Presensi Siswa' : 'Masuk Dashboard Mentor'}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[34px] rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  currentView === 'mentor'
                    ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                    : 'bg-blue-600 text-white border-blue-700 hover:bg-blue-700'
                }`}
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden min-[420px]:inline font-display tracking-wide">
                  {currentView === 'mentor' ? 'ABSEN' : 'PORTAL'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
