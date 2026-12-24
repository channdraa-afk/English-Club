import React, { useState } from 'react';
import { Shield, UserPlus, Home, Gamepad2 } from 'lucide-react';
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
    <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b-2 border-slate-200/80">
      <div className="max-w-4xl mx-auto px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2">
        {/* Friendly Rounded Brand Logo & Title */}
        <div
          onClick={handleLogoTap}
          className="flex items-center gap-2 cursor-pointer select-none group min-w-0"
          title="English Club SMEGA"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white border-2 border-blue-200 shadow-[0_2px_0_0_#bfdbfe] flex items-center justify-center p-0.5 group-active:translate-y-0.5 transition-transform overflow-hidden shrink-0">
            <img src="/logo.png" alt="EC SMEGA Logo" className="w-full h-full object-contain" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-[#262626] text-xs sm:text-base leading-tight whitespace-nowrap">
                English Club
              </span>
              <span className="hidden sm:inline bg-blue-50 text-blue-700 text-[10px] font-extrabold px-1.5 py-0.5 rounded-lg border border-blue-200 shrink-0">
                SMEGA
              </span>
            </div>
            <p className="text-[10px] text-slate-500 font-semibold truncate hidden min-[440px]:block">
              SMK Negeri 1 Purbalingga
            </p>
          </div>
        </div>

        {/* Navigation & Actions (Friendly Duolingo 2.0 Pills, EC Logo Colors) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Status Sesi Badge (Desktop) */}
          <div
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-600 shrink-0"
            title={activeMeetingTitle ? `Sesi: ${activeMeetingTitle}` : 'Status Sesi English Club'}
          >
            <span className={`w-2 h-2 rounded-full ${isMeetingActive ? 'bg-green-500' : 'bg-slate-300'}`} />
            <span>{isMeetingActive ? 'Sesi Dibuka' : 'Sesi Ditutup'}</span>
          </div>

          {onGoHome && (
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                onGoHome();
              }}
              title="Kembali ke Beranda Website Resmi EC SMEGA"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[36px] rounded-xl bg-white hover:bg-blue-50/70 text-[#262626] border-2 border-slate-200 shadow-[0_2px_0_0_#e2e8f0] text-xs font-bold active:translate-y-0.5 active:shadow-none transition-[transform,background-color] duration-100 shrink-0 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span className="hidden min-[390px]:inline">Beranda</span>
            </button>
          )}

          {(hasActiveQuiz || currentView === 'arena') && onOpenArena && (
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                if (currentView === 'arena') onSwitchView('student');
                else onOpenArena();
              }}
              title={currentView === 'arena' ? 'Kembali ke Presensi' : 'Masuk Kuis EC Arena'}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[36px] rounded-xl text-xs font-bold border-2 active:translate-y-0.5 active:shadow-none transition-[transform,background-color] duration-100 shrink-0 cursor-pointer ${
                currentView === 'arena'
                  ? 'bg-yellow-100 text-[#262626] border-yellow-300 shadow-[0_2px_0_0_#eab308]'
                  : 'bg-yellow-400 hover:bg-yellow-300 text-[#262626] border-yellow-500 shadow-[0_2px_0_0_#ca8a04]'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden min-[400px]:inline">
                {currentView === 'arena' ? 'Presensi' : 'Arena'}
              </span>
              {hasActiveQuiz && currentView !== 'arena' && (
                <span className="w-1.5 h-1.5 rounded-full bg-green-600" />
              )}
            </button>
          )}

          {isRegistrationOpen && currentView === 'student' && (
            <button
              onClick={() => {
                sound.playPop();
                onOpenRegister();
              }}
              title="Pendaftaran Anggota Baru"
              className="flex items-center gap-1 px-2.5 sm:px-3 min-h-[36px] rounded-xl bg-yellow-50 hover:bg-yellow-100 text-[#262626] border-2 border-yellow-300 shadow-[0_2px_0_0_#eab308] text-xs font-bold active:translate-y-0.5 active:shadow-none transition-[transform,background-color] duration-100 shrink-0 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden min-[460px]:inline">Daftar</span>
            </button>
          )}

          {isMentorLoggedIn && (
            <button
              onClick={() => {
                sound.playPop();
                onSwitchView(currentView === 'mentor' ? 'student' : 'mentor');
              }}
              title={currentView === 'mentor' ? 'Pindah ke Presensi Siswa' : 'Masuk Dashboard Mentor'}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[36px] rounded-xl text-xs font-bold border-2 active:translate-y-0.5 active:shadow-none transition-[transform,background-color] duration-100 shrink-0 cursor-pointer ${
                currentView === 'mentor'
                  ? 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200 shadow-[0_2px_0_0_#bfdbfe]'
                  : 'bg-blue-600 hover:bg-blue-500 text-white border-blue-700 shadow-[0_2px_0_0_#1e3a8a]'
              }`}
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden min-[420px]:inline">
                {currentView === 'mentor' ? 'Ke Presensi' : 'Dashboard'}
              </span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
