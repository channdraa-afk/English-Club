import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Sliders, 
  FileSpreadsheet, 
  Users, 
  Sparkles, 
  UserPlus, 
  Award, 
  LogOut, 
  ArrowLeft, 
  Crown, 
  ShieldAlert, 
  Lock, 
  ChevronLeft, 
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Menu,
  X,
  Radio, 
  Layers,
  HeartHandshake,
  Star,
  Database,
  UserCog,
  Gamepad2,
  FileText,
  Wallet
} from 'lucide-react';
import { Member, Meeting, Attendance, Registration, TalentStar } from '../../types/database';
import { MeetingControl } from './MeetingControl';
import { ReportRecap } from './ReportRecap';
import { MentorAttendance } from './MentorAttendance';
import { LiveMonitorA21 } from './LiveMonitorA21';
import { TalentScoutA21 } from './TalentScoutA21';
import { AgendaVault } from './AgendaVault';
import { RegistrationApprovals } from './RegistrationApprovals';
import { StructureView } from './StructureView';
import { MentorDisciplineRadar } from './MentorDisciplineRadar';
import { SuperAdminModal } from './SuperAdminModal';
import { RoleSecretModal, RoleType } from './RoleSecretModal';
import { DataVault } from './DataVault';
import { MemberRosterManager } from './MemberRosterManager';
import { QuizManager } from './QuizManager';
import { sound } from '../../lib/audio';
import { safeStorage } from '../../lib/storage';

const AdminDocGenerator = React.lazy(() =>
  import('./AdminDocGenerator').then((m) => ({ default: m.AdminDocGenerator }))
);
const TreasuryPanel = React.lazy(() =>
  import('./TreasuryPanel').then((m) => ({ default: m.TreasuryPanel }))
);

export type TabId = 
  | 'session'
  | 'quiz'
  | 'roster_manager'
  | 'approvals'
  | 'data_vault'
  | 'live_monitor'
  | 'talent_scout'
  | 'recap'
  | 'agenda_a21'
  | 'mentor_attendance'
  | 'agenda_a20'
  | 'radar'
  | 'structure'
  | 'admin_docs'
  | 'treasury';

export const TAB_CONFIG: Record<
  TabId,
  { category: 'general' | 'a21' | 'a20' | 'treasury'; superOnly?: boolean; treasurerOnly?: boolean }
> = {
  // General (Super Admin)
  session: { category: 'general', superOnly: true },
  roster_manager: { category: 'general', superOnly: true },
  approvals: { category: 'general', superOnly: true },
  data_vault: { category: 'general', superOnly: true },

  // A21 (Adik Kelas)
  quiz: { category: 'a21', superOnly: false },
  live_monitor: { category: 'a21', superOnly: false },
  talent_scout: { category: 'a21', superOnly: false },
  recap: { category: 'a21', superOnly: false },
  agenda_a21: { category: 'a21', superOnly: false },

  // A20 (Pengurus)
  admin_docs: { category: 'a20', superOnly: false },
  mentor_attendance: { category: 'a20', superOnly: false },
  radar: { category: 'a20', superOnly: false },
  structure: { category: 'a20', superOnly: false },
  agenda_a20: { category: 'a20', superOnly: true },

  // Kas (Bendahara & Super Admin)
  treasury: { category: 'treasury', treasurerOnly: true },
};

export const getTabCategory = (tab: TabId): 'general' | 'a21' | 'a20' | 'treasury' => {
  return TAB_CONFIG[tab]?.category || 'a21';
};

interface MentorDashboardProps {
  members: Member[];
  meetings: Meeting[];
  attendances: Attendance[];
  activeMeeting: Meeting | null;
  registrations: Registration[];
  isRegistrationOpen: boolean;
  currentPin: string;
  mentorToken: string;
  onMentorTokenUpdated: (tok: string) => void;
  isManualBypass: boolean;
  onToggleManualBypass: (state: boolean) => void;
  isSuperAdmin: boolean;
  isTreasurer?: boolean;
  isSecretary?: boolean;
  onSuperAdminUnlock: (sig?: string) => void;
  onSuperAdminLock: () => void;
  onRoleUnlock?: (role: RoleType, token: string) => void;
  onRoleLock?: (role: RoleType) => void;
  onMeetingUpdated: () => void;
  onToggleRegistration: (state: boolean) => void;
  onPinUpdated: (pin: string) => void;
  onAttendanceChanged: () => void;
  onRefreshRegistrations: () => void;
  onMemberAdded: () => void;
  onQuizSessionChanged?: (session: any) => void;
  talentStars?: TalentStar[];
  onAddTalentStar?: (star: Omit<TalentStar, 'id' | 'created_at'>) => Promise<void>;
  onRemoveTalentStar?: (starId: string) => Promise<void>;
  isSandboxActive?: boolean;
  onLogout: () => void;
  onBackToStudent: () => void;
}

export const MentorDashboard: React.FC<MentorDashboardProps> = ({
  members,
  meetings,
  attendances,
  activeMeeting,
  registrations,
  isRegistrationOpen,
  currentPin,
  mentorToken,
  onMentorTokenUpdated,
  isManualBypass,
  onToggleManualBypass,
  isSuperAdmin,
  isTreasurer = false,
  isSecretary = false,
  onSuperAdminUnlock,
  onSuperAdminLock,
  onRoleUnlock,
  onRoleLock,
  onMeetingUpdated,
  onToggleRegistration,
  onPinUpdated,
  onAttendanceChanged,
  onRefreshRegistrations,
  onMemberAdded,
  onQuizSessionChanged,
  talentStars,
  onAddTalentStar,
  onRemoveTalentStar,
  isSandboxActive = false,
  onLogout,
  onBackToStudent,
}) => {
  const canAccessTreasury = isSuperAdmin || isTreasurer;
  const [activeTab, setActiveTabState] = useState<TabId>(() => {
    const saved = safeStorage.get('ec_active_tab', 'session') as TabId | null;
    const allowedRegular: TabId[] = (Object.keys(TAB_CONFIG) as TabId[]).filter(
      (k) => !TAB_CONFIG[k].superOnly && !TAB_CONFIG[k].treasurerOnly
    );
    if (saved) {
      if ((saved as any) === 'agenda') return 'agenda_a21';
      if (
        saved in TAB_CONFIG &&
        (isSuperAdmin || (saved === 'treasury' && isTreasurer) || allowedRegular.includes(saved))
      ) {
        return saved;
      }
    }
    return isSuperAdmin ? 'session' : isTreasurer ? 'treasury' : 'mentor_attendance';
  });

  const [currentCategory, setCurrentCategory] = useState<'general' | 'a21' | 'a20' | 'treasury' | 'all'>(() => {
    return isSuperAdmin ? 'general' : isTreasurer ? 'treasury' : 'a20';
  });

  const setActiveTab = (tab: TabId) => {
    setActiveTabState(tab);
    safeStorage.set('ec_active_tab', tab, 'session');
    const tabCat = getTabCategory(tab);
    if (currentCategory !== 'all' && currentCategory !== tabCat) {
      setCurrentCategory(tabCat);
    }
  };

  const [isSuperModalOpen, setIsSuperModalOpen] = useState(false);
  const [roleModal, setRoleModal] = useState<{ role: RoleType; mode: 'login' | 'change_password' } | null>(null);
  const [headerTapCount, setHeaderTapCount] = useState(0);
  const [copiedTokenNotice, setCopiedTokenNotice] = useState<string | null>(null);
  const [isTokenExpanded, setIsTokenExpanded] = useState(false);
  const [isMoreSheetOpen, setIsMoreSheetOpen] = useState(false);

  const handleSecretHeaderTap = () => {
    if (isSuperAdmin) return;
    sound.playPop();
    const next = headerTapCount + 1;
    if (next >= 3) {
      setHeaderTapCount(0);
      setIsSuperModalOpen(true);
    } else {
      setHeaderTapCount(next);
      setTimeout(() => setHeaderTapCount(0), 2500);
    }
  };

  const tabsScrollRef = useRef<HTMLDivElement>(null);

  // Coherence & safety guard: keep activeTab aligned with permissions and active category
  useEffect(() => {
    if (!isSuperAdmin && TAB_CONFIG[activeTab]?.superOnly) {
      setActiveTab('live_monitor');
      return;
    }
    if (!canAccessTreasury && (TAB_CONFIG[activeTab]?.treasurerOnly || currentCategory === 'treasury')) {
      setCurrentCategory('a20');
      setActiveTab('mentor_attendance');
      return;
    }
    if (currentCategory !== 'all') {
      const tabCat = getTabCategory(activeTab);
      if (tabCat !== currentCategory) {
        if (currentCategory === 'a21') setActiveTab('live_monitor');
        else if (currentCategory === 'a20') setActiveTab('mentor_attendance');
        else if (currentCategory === 'general') setActiveTab(isSuperAdmin ? 'session' : 'live_monitor');
        else if (currentCategory === 'treasury') setActiveTab('treasury');
      }
    }
  }, [isSuperAdmin, canAccessTreasury, activeTab, currentCategory]);

  const pendingRegsCount = registrations.filter((r) => r.status === 'pending').length;

  const officialMeetings = useMemo(() => {
    return meetings.filter(
      (m) => m.token !== 'COBA' && !m.title?.includes('[UJI COBA]')
    );
  }, [meetings]);

  interface TabItem {
    id: TabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    category: 'general' | 'a21' | 'a20' | 'treasury';
    superOnly: boolean;
    treasurerOnly?: boolean;
  }

  const allTabs: TabItem[] = [
    // --- 🌐 UMUM (SISTEM & PUSAT) ---
    { id: 'session', label: 'Sesi & Token', icon: Sliders, category: 'general', superOnly: true },
    { id: 'roster_manager', label: 'Data Siswa', icon: UserCog, category: 'general', superOnly: true },
    { id: 'approvals', label: 'ACC Daftar', icon: UserPlus, badge: pendingRegsCount, category: 'general', superOnly: true },
    { id: 'data_vault', label: 'Backup & Reset', icon: Database, category: 'general', superOnly: true },

    // --- 🎒 OPERASIONAL A21 (ADIK KELAS) ---
    { id: 'live_monitor', label: 'Pantau & Izin', icon: Radio, category: 'a21', superOnly: false },
    { id: 'quiz', label: 'Kuis Arena', icon: Gamepad2, category: 'a21', superOnly: false },
    { id: 'talent_scout', label: 'Bakat Lomba', icon: Star, category: 'a21', superOnly: false },
    { id: 'recap', label: 'Buku Rapor', icon: FileSpreadsheet, category: 'a21', superOnly: false },
    { id: 'agenda_a21', label: 'Kotak Saran', icon: Sparkles, category: 'a21', superOnly: false },

    // --- 🛡️ INTERNAL A20 (PENGURUS) ---
    { id: 'mentor_attendance', label: 'Presensi', icon: Users, category: 'a20', superOnly: false },
    { id: 'admin_docs', label: 'Surat .docx', icon: FileText, category: 'a20', superOnly: false },
    { id: 'radar', label: 'Kedis A20', icon: ShieldAlert, category: 'a20', superOnly: false },
    { id: 'structure', label: 'Struktur', icon: Award, category: 'a20', superOnly: false },
    { id: 'agenda_a20', label: 'Curhat A20', icon: HeartHandshake, category: 'a20', superOnly: true },

    // --- 💰 KAS (BENDAHARA & SUPER ADMIN) ---
    { id: 'treasury', label: 'Kas Bendahara', icon: Wallet, category: 'treasury', superOnly: false, treasurerOnly: true },
  ];

  // Filter tabs for display
  const visibleTabs = allTabs.filter((t) => {
    if (!isSuperAdmin && t.superOnly) {
      return false;
    }
    if (t.treasurerOnly && !canAccessTreasury) {
      return false;
    }
    if (currentCategory === 'all') return true;
    return t.category === currentCategory;
  });

  const [hasOverflow, setHasOverflow] = useState(false);

  // Horizontal mouse-wheel scroll translation & overflow detector
  useEffect(() => {
    const el = tabsScrollRef.current;
    if (!el) return;

    const checkOverflow = () => {
      setHasOverflow(el.scrollWidth > el.clientWidth + 4);
    };

    checkOverflow();

    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth > el.clientWidth) {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          el.scrollLeft += e.deltaY;
        }
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', checkOverflow);

    return () => {
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', checkOverflow);
    };
  }, [visibleTabs]);

  // Smooth scroll helper for tab navigation buttons
  const handleScrollTabs = (direction: 'left' | 'right') => {
    sound.playPop();
    if (tabsScrollRef.current) {
      const scrollAmount = direction === 'left' ? -220 : 220;
      tabsScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-3.5 sm:px-6 pt-3 sm:pt-5 pb-10 space-y-3 sm:space-y-4">
      {/* Compact Editorial Top Bar (crop-frame corner accents) */}
      <div className="surface-card crop-frame flex items-center justify-between gap-2 px-3.5 py-2.5 sm:px-5 sm:py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => {
              sound.playPop();
              onBackToStudent();
            }}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[#F7F9FC] hover:bg-blue-50 text-[#262626] border border-slate-200 transition-colors shrink-0 cursor-pointer"
            title="Kembali ke Presensi Siswa"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div
            onClick={handleSecretHeaderTap}
            className="min-w-0 cursor-pointer select-none leading-tight"
            title={isSuperAdmin ? undefined : 'Portal Pengurus EC SMEGA'}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display font-bold text-[#262626] text-sm sm:text-base tracking-wide truncate">
                {isSuperAdmin ? 'COMMAND' : 'PORTAL'}
              </h2>
              {isSuperAdmin && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-yellow-50 text-[#262626] border border-yellow-300 text-[10px] font-bold shrink-0">
                  <Crown className="w-3 h-3 text-yellow-500" />
                  <span>Chandra</span>
                </span>
              )}
              {!isSuperAdmin && isTreasurer && (
                <span className="px-2 py-0.5 rounded-md bg-green-50 text-green-700 border border-green-200 text-[10px] font-bold shrink-0">
                  Bendahara
                </span>
              )}
              {!isSuperAdmin && isSecretary && (
                <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold shrink-0">
                  Sekretaris
                </span>
              )}
            </div>
            <p className="text-[11px] font-medium text-slate-500 truncate mt-0.5">
              {isSuperAdmin ? 'Super Admin EC SMEGA' : 'Pengurus Angkatan 20'}
            </p>
          </div>
        </div>

        {/* Desktop Actions with Tilted Slash Dividers */}
        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          {isSuperAdmin && (
            <button
              onClick={() => {
                sound.playPop();
                onSuperAdminLock();
              }}
              className="flex items-center gap-1.5 px-3 min-h-[34px] rounded-lg bg-yellow-50 hover:bg-yellow-100 text-[#262626] border border-yellow-300 text-xs font-bold transition-colors cursor-pointer"
              title="Kunci Akses Super Admin"
            >
              <Lock className="w-3.5 h-3.5 text-yellow-600" />
              <span>Kunci Admin</span>
            </button>
          )}

          {!isSuperAdmin && isTreasurer && (
            <>
              <button
                onClick={() => {
                  sound.playPop();
                  setRoleModal({ role: 'treasurer', mode: 'change_password' });
                }}
                className="flex items-center px-2.5 min-h-[34px] rounded-lg bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Sandi Kas
              </button>
              <button
                onClick={() => {
                  sound.playPop();
                  onRoleLock?.('treasurer');
                }}
                className="flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Kunci Kas</span>
              </button>
            </>
          )}

          {!isSuperAdmin && isSecretary && (
            <>
              <button
                onClick={() => {
                  sound.playPop();
                  setRoleModal({ role: 'secretary', mode: 'change_password' });
                }}
                className="flex items-center px-2.5 min-h-[34px] rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Sandi Sekre
              </button>
              <button
                onClick={() => {
                  sound.playPop();
                  onRoleLock?.('secretary');
                }}
                className="flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Kunci Sekre</span>
              </button>
            </>
          )}

          <span className="nav-slash" aria-hidden="true" />
          <button
            onClick={() => {
              sound.playPop();
              onLogout();
            }}
            className="flex items-center gap-1.5 px-3 min-h-[34px] rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-bold transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>

        {/* Mobile Slide-Over Menu Trigger (Madhouse Editorial Style) */}
        <button
          type="button"
          onClick={() => {
            sound.playPop();
            setIsMoreSheetOpen(true);
          }}
          className="md:hidden relative inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg bg-white hover:bg-blue-50 text-[#262626] border border-slate-200 text-xs font-display font-bold tracking-wider shrink-0 cursor-pointer"
          aria-label="Buka Menu Portal"
        >
          <Menu className="w-4 h-4 text-blue-700" />
          <span>MENU</span>
          {isSuperAdmin && pendingRegsCount > 0 && (
            <span className="w-2 h-2 rounded-full bg-red-500" />
          )}
        </button>
      </div>

      {/* Crisp Paper Token Strip (3px Blue Left Accent, zero duplicate Copy) */}
      {activeMeeting && (
        <div className="surface-card border-l-[3px] border-l-blue-600 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4">
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setIsTokenExpanded((v) => !v);
              }}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-blue-700 shrink-0" />
              <span className="text-[11px] font-display font-semibold tracking-wider text-slate-500 shrink-0">
                TOKEN A21
              </span>
              {!isTokenExpanded && (
                <span className="font-display font-bold text-sm tracking-widest text-blue-700 truncate">
                  {activeMeeting.is_holiday ? 'LIBUR' : activeMeeting.token || 'BELUM'}
                </span>
              )}
              <span className="ml-auto sm:ml-0 text-slate-400 shrink-0">
                {isTokenExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            {!isTokenExpanded && !activeMeeting.is_holiday && activeMeeting.token && (
              <button
                type="button"
                onClick={() => {
                  sound.playSuccess();
                  navigator.clipboard.writeText(activeMeeting.token || '');
                  setCopiedTokenNotice('Token Hadir Penuh disalin.');
                  setTimeout(() => setCopiedTokenNotice(null), 2200);
                }}
                className="inline-flex items-center gap-1 px-3 min-h-[32px] rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold active:translate-y-0.5 transition-[transform,background-color] duration-100 cursor-pointer shrink-0"
              >
                <Copy className="w-3 h-3" />
                <span>Salin</span>
              </button>
            )}
          </div>

          {copiedTokenNotice && (
            <p className="px-4 pb-2 text-[11px] font-semibold text-green-700">
              {copiedTokenNotice}
            </p>
          )}

          {isTokenExpanded && (
            <div className="px-3.5 sm:px-4 pb-3.5 pt-2.5 bg-[#F7F9FC] border-t border-dotted border-slate-300 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-slate-500">
                  {isSuperAdmin ? 'Seluruh token aktif hari ini' : 'Akses lihat & salin (Read-Only)'}
                </p>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      setCurrentCategory('general');
                      setActiveTab('session');
                      setIsTokenExpanded(false);
                    }}
                    className="link-sweep inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 cursor-pointer"
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Ubah Token</span>
                  </button>
                )}
              </div>

              <div className={`grid grid-cols-1 ${isSuperAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2`}>
                <div className="p-3 rounded-lg bg-white border border-slate-200 border-l-[3px] border-l-blue-600 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold text-slate-500 block">
                      Hadir Penuh A21
                    </span>
                    <span className="font-display text-base font-bold tracking-widest text-[#262626] truncate block">
                      {activeMeeting.is_holiday ? 'LIBUR' : activeMeeting.token || 'Belum'}
                    </span>
                  </div>
                  {!activeMeeting.is_holiday && activeMeeting.token && (
                    <button
                      type="button"
                      onClick={() => {
                        sound.playSuccess();
                        navigator.clipboard.writeText(activeMeeting.token || '');
                        setCopiedTokenNotice('Token Hadir Penuh disalin.');
                        setTimeout(() => setCopiedTokenNotice(null), 2200);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      Salin
                    </button>
                  )}
                </div>

                <div className="p-3 rounded-lg bg-white border border-slate-200 border-l-[3px] border-l-sky-500 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold text-slate-500 block">
                      Izin Setengah (15:40+)
                    </span>
                    <span className="font-display text-base font-bold tracking-widest text-[#262626] truncate block">
                      {activeMeeting.is_holiday ? 'LIBUR' : activeMeeting.half_token || 'Belum'}
                    </span>
                  </div>
                  {!activeMeeting.is_holiday && activeMeeting.half_token && (
                    <button
                      type="button"
                      onClick={() => {
                        sound.playSuccess();
                        navigator.clipboard.writeText(activeMeeting.half_token || '');
                        setCopiedTokenNotice('Token Izin Setengah disalin.');
                        setTimeout(() => setCopiedTokenNotice(null), 2200);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      Salin
                    </button>
                  )}
                </div>

                {isSuperAdmin && (
                  <div className="p-3 rounded-lg bg-white border border-slate-200 border-l-[3px] border-l-yellow-400 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold text-slate-500 block">
                        Pengurus A20
                      </span>
                      <span className="font-display text-base font-bold tracking-widest text-[#262626] truncate block">
                        {activeMeeting.is_holiday ? 'LIBUR' : activeMeeting.mentor_token || mentorToken || 'Belum'}
                      </span>
                    </div>
                    {!activeMeeting.is_holiday && (activeMeeting.mentor_token || mentorToken) && (
                      <button
                        type="button"
                        onClick={() => {
                          sound.playSuccess();
                          navigator.clipboard.writeText(activeMeeting.mentor_token || mentorToken || '');
                          setCopiedTokenNotice('Token Pengurus A20 disalin.');
                          setTimeout(() => setCopiedTokenNotice(null), 2200);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-yellow-50 hover:bg-yellow-100 text-[#262626] border border-yellow-300 text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        Salin
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Desktop Bilingual Editorial Category Bar (Tilted Slashes + Underline Sweep) */}
      <nav
        aria-label="Kategori Dashboard"
        className="hidden md:flex items-center justify-start gap-5 px-2 pt-1 pb-2 border-b border-dotted border-slate-300"
      >
        {isSuperAdmin && (
          <>
            <button
              onClick={() => {
                sound.playPop();
                setCurrentCategory('general');
                if (getTabCategory(activeTab) !== 'general') setActiveTab('session');
              }}
              data-active={currentCategory === 'general'}
              className="link-sweep text-left pb-1 cursor-pointer"
            >
              <span className={`font-display text-sm font-bold tracking-wide block leading-none ${currentCategory === 'general' ? 'text-blue-700' : 'text-[#262626]'}`}>
                GENERAL
              </span>
              <span className="text-[10px] font-semibold text-slate-500">Sistem &amp; Sesi</span>
            </button>
            <span className="nav-slash" aria-hidden="true" />
          </>
        )}

        <button
          onClick={() => {
            sound.playPop();
            setCurrentCategory('a21');
            if (getTabCategory(activeTab) !== 'a21') setActiveTab('live_monitor');
          }}
          data-active={currentCategory === 'a21'}
          className="link-sweep text-left pb-1 cursor-pointer"
        >
          <span className={`font-display text-sm font-bold tracking-wide block leading-none ${currentCategory === 'a21' ? 'text-blue-700' : 'text-[#262626]'}`}>
            MEMBERS
          </span>
          <span className="text-[10px] font-semibold text-slate-500">Adik Kelas A21</span>
        </button>

        <span className="nav-slash" aria-hidden="true" />

        <button
          onClick={() => {
            sound.playPop();
            setCurrentCategory('a20');
            if (getTabCategory(activeTab) !== 'a20') setActiveTab('mentor_attendance');
          }}
          data-active={currentCategory === 'a20'}
          className="link-sweep text-left pb-1 cursor-pointer"
        >
          <span className={`font-display text-sm font-bold tracking-wide block leading-none ${currentCategory === 'a20' ? 'text-blue-700' : 'text-[#262626]'}`}>
            TEAM
          </span>
          <span className="text-[10px] font-semibold text-slate-500">Pengurus A20</span>
        </button>

        {canAccessTreasury && (
          <>
            <span className="nav-slash" aria-hidden="true" />
            <button
              onClick={() => {
                sound.playPop();
                setCurrentCategory('treasury');
                setActiveTab('treasury');
              }}
              data-active={currentCategory === 'treasury'}
              className="link-sweep text-left pb-1 cursor-pointer"
            >
              <span className={`font-display text-sm font-bold tracking-wide block leading-none ${currentCategory === 'treasury' ? 'text-green-700' : 'text-[#262626]'}`}>
                TREASURY
              </span>
              <span className="text-[10px] font-semibold text-slate-500">Kas Bendahara</span>
            </button>
          </>
        )}

        <span className="nav-slash" aria-hidden="true" />

        <button
          onClick={() => {
            sound.playPop();
            setCurrentCategory('all');
          }}
          data-active={currentCategory === 'all'}
          className="link-sweep ml-auto text-left pb-1 cursor-pointer inline-flex items-center gap-1.5"
          title="Tampilkan Semua Tab"
        >
          <Layers className="w-3.5 h-3.5 text-slate-400" />
          <div>
            <span className={`font-display text-xs font-bold tracking-wide block leading-none ${currentCategory === 'all' ? 'text-blue-700' : 'text-slate-600'}`}>
              ALL
            </span>
            <span className="text-[10px] font-semibold text-slate-400">Semua Menu</span>
          </div>
        </button>
      </nav>

      {/* Sub-Tab Strip (Hairline Crisp Pills) */}
      {visibleTabs.length > 1 && (
        <div className="relative flex items-center gap-1.5">
          {hasOverflow && (
            <button
              onClick={() => handleScrollTabs('left')}
              className="hidden md:flex p-2 rounded-lg bg-white hover:bg-blue-50 text-slate-600 border border-slate-200 shrink-0 cursor-pointer"
              title="Geser Tab ke Kiri"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          <div
            ref={tabsScrollRef}
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none flex-1 justify-start"
          >
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    sound.playPop();
                    setActiveTab(tab.id);
                  }}
                  className={`flex items-center gap-1.5 px-3 sm:px-3.5 min-h-[36px] rounded-lg text-xs whitespace-nowrap transition-colors select-none cursor-pointer border ${
                    isActive
                      ? 'bg-blue-50 text-blue-700 border-blue-300 font-bold'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-blue-200 hover:text-[#262626] font-semibold'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {Boolean(tab.badge && tab.badge > 0) && (
                    <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-bold">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {hasOverflow && (
            <button
              onClick={() => handleScrollTabs('right')}
              className="hidden md:flex p-2 rounded-lg bg-white hover:bg-blue-50 text-slate-600 border border-slate-200 shrink-0 cursor-pointer"
              title="Geser Tab ke Kanan"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Active Tab Views */}
      {/* Live Monitor & Bantu Absen A21 (Unified Cockpit - Accessible by ALL Mentors & SuperAdmin) */}
      {activeTab === 'live_monitor' && (
        <LiveMonitorA21
          members={members}
          activeMeeting={activeMeeting}
          attendances={attendances}
          talentStars={talentStars}
          meetings={officialMeetings}
          canReviewLeaves={isSuperAdmin || isSecretary}
          reviewerLabel={isSuperAdmin ? 'Super Admin' : 'Sekretaris'}
          onAttendanceChanged={onAttendanceChanged}
        />
      )}

      {/* Radar Bibit Lomba A21 (Accessible by ALL Mentors & SuperAdmin) */}
      {activeTab === 'talent_scout' && onAddTalentStar && onRemoveTalentStar && (
        <TalentScoutA21
          members={members}
          meetings={officialMeetings}
          talentStars={talentStars || []}
          onAddStar={onAddTalentStar}
          onRemoveStar={onRemoveTalentStar}
          activeMeeting={activeMeeting}
        />
      )}

      {/* Sesi & Token Control */}
      {activeTab === 'session' && isSuperAdmin && (
        <MeetingControl
          activeMeeting={activeMeeting}
          meetings={meetings}
          mentorToken={mentorToken}
          onMentorTokenUpdated={onMentorTokenUpdated}
          isManualBypass={isManualBypass}
          onToggleManualBypass={onToggleManualBypass}
          onMeetingUpdated={onMeetingUpdated}
          isRegistrationOpen={isRegistrationOpen}
          onToggleRegistration={onToggleRegistration}
          currentPin={currentPin}
          onPinUpdated={onPinUpdated}
          onAttendanceChanged={onAttendanceChanged}
        />
      )}

      {/* EC Arena Kuis Live Multi-Ruangan (Accessible by ALL Mentors) */}
      {activeTab === 'quiz' && (
        <QuizManager
          activeMeetingId={activeMeeting?.id}
          onAwardTalentStar={onAddTalentStar}
          totalA21Count={members.filter((m) => m.generation === 21 && m.status === 'active').length || 99}
          onSessionChanged={onQuizSessionChanged}
        />
      )}

      {/* Rekap Rapor Bulanan (Accessible by ALL Mentors & SuperAdmin) */}
      {activeTab === 'recap' && (
        <ReportRecap
          members={members}
          meetings={officialMeetings}
          attendances={attendances}
          activeMeeting={activeMeeting}
          isSuperAdmin={isSuperAdmin}
          onAttendanceChanged={onAttendanceChanged}
          talentStars={talentStars}
        />
      )}

      {/* Radar & Rekap Presensi Pengurus A20 (Accessible by Kedis & ALL Mentors) */}
      {activeTab === 'radar' && (
        <MentorDisciplineRadar
          members={members}
          meetings={officialMeetings}
          attendances={attendances}
          isSuperAdmin={isSuperAdmin}
          onAttendanceChanged={onAttendanceChanged}
        />
      )}

      {/* Presensi Mandiri Pengurus A20 */}
      {activeTab === 'mentor_attendance' && (
        <MentorAttendance
          members={members}
          activeMeeting={activeMeeting}
          meetings={officialMeetings}
          attendances={attendances}
          isManualBypass={isManualBypass}
          isSuperAdmin={isSuperAdmin}
          onAttendanceChanged={onAttendanceChanged}
        />
      )}

      {/* Suara & Masukan Adik Kelas (Accessible by ALL Mentors & SuperAdmin) */}
      {activeTab === 'agenda_a21' && (
        <AgendaVault
          attendances={attendances}
          members={members}
          activeMeeting={activeMeeting}
          meetings={officialMeetings}
          isSuperAdmin={isSuperAdmin}
          initialGroup="a21"
          lockGroup={true}
        />
      )}

      {/* Curhat & Evaluasi Pengurus A20 (Strictly Super Admin Only) */}
      {activeTab === 'agenda_a20' && isSuperAdmin && (
        <AgendaVault
          attendances={attendances}
          members={members}
          activeMeeting={activeMeeting}
          meetings={officialMeetings}
          isSuperAdmin={isSuperAdmin}
          initialGroup="a20"
          lockGroup={true}
        />
      )}

      {/* Kelola Master Anggota & Mutasi Siswa (Strictly Super Admin Only) */}
      {activeTab === 'roster_manager' && isSuperAdmin && (
        <MemberRosterManager
          members={members}
          attendances={attendances}
          onMemberMutated={() => {
            onMemberAdded();
            onAttendanceChanged();
          }}
        />
      )}

      {/* ACC Anggota Baru */}
      {activeTab === 'approvals' && isSuperAdmin && (
        <RegistrationApprovals
          registrations={registrations}
          members={members}
          onRefreshRegistrations={onRefreshRegistrations}
          onMemberAdded={onMemberAdded}
        />
      )}

      {/* Brankas Reset & Keamanan Data (Strictly Super Admin Only) */}
      {activeTab === 'data_vault' && isSuperAdmin && (
        <DataVault
          activeMeeting={activeMeeting}
          attendances={attendances}
          registrations={registrations}
          members={members}
          isSandboxActive={isSandboxActive}
          onDataChanged={onAttendanceChanged}
        />
      )}

      {/* Struktur Pengurus A20 */}
      {activeTab === 'structure' && (
        <StructureView 
          members={members} 
          isSuperAdmin={isSuperAdmin}
          isTreasurer={isTreasurer}
          isSecretary={isSecretary}
          onRequestSuperAdmin={() => setIsSuperModalOpen(true)}
          onRequestRole={(role) => setRoleModal({ role, mode: 'login' })}
        />
      )}

      {/* Kas Bendahara (Khusus Bendahara & Super Admin, Lazy-loaded) */}
      {activeTab === 'treasury' && canAccessTreasury && (
        <React.Suspense
          fallback={
            <div className="surface-card flex flex-col items-center justify-center p-12 text-slate-500 font-semibold space-y-3">
              <div className="w-7 h-7 border-[3px] border-green-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm">Memuat buku kas...</p>
            </div>
          }
        >
          <TreasuryPanel
            members={members}
            meetings={officialMeetings}
            recorderLabel={isSuperAdmin ? 'Super Admin' : 'Bendahara'}
          />
        </React.Suspense>
      )}

      {/* Generator Administrasi & Dokumen Resmi (.docx) */}
      {activeTab === 'admin_docs' && (
        <React.Suspense
          fallback={
            <div className="surface-card flex flex-col items-center justify-center p-12 text-slate-500 font-semibold space-y-3">
              <div className="w-7 h-7 border-[3px] border-blue-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm">Memuat generator dokumen...</p>
            </div>
          }
        >
          <AdminDocGenerator
            members={members}
            meetings={officialMeetings}
            attendances={attendances}
          />
        </React.Suspense>
      )}

      {/* Madhouse-Inspired Bright Slide-Over Mobile Drawer (2-col bilingual + EC SMEGA watermark) */}
      {isMoreSheetOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex justify-end bg-[#262626]/30 backdrop-blur-[2px]"
          onClick={() => setIsMoreSheetOpen(false)}
        >
          <aside
            aria-label="Menu Navigasi Portal"
            className="relative w-full max-w-[360px] h-[100dvh] bg-white border-l border-slate-200 flex flex-col overflow-hidden animate-drawer-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Subtle EC Blue Left Strip Accent */}
            <div className="absolute left-0 top-0 bottom-0 w-1 bg-blue-600" aria-hidden="true" />

            {/* Drawer Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-dotted border-slate-300 shrink-0">
              <div className="leading-none">
                <span className="font-display font-bold text-base tracking-wider text-[#262626] block">
                  MENU
                </span>
                <span className="text-[11px] font-semibold text-blue-700">
                  Portal Pengurus EC SMEGA
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMoreSheetOpen(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border border-slate-200 text-[#262626] hover:bg-slate-50 cursor-pointer"
                aria-label="Tutup Menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable 2-Column Bilingual Menu Grid */}
            <div className="relative z-10 flex-1 overflow-y-auto px-5 py-5 space-y-5">
              {([
                { key: 'general', title: 'GENERAL', sub: 'Sistem & Sesi', bar: 'border-l-blue-600' },
                { key: 'a21', title: 'MEMBERS', sub: 'Adik Kelas A21', bar: 'border-l-blue-600' },
                { key: 'a20', title: 'TEAM', sub: 'Pengurus A20', bar: 'border-l-sky-500' },
                { key: 'treasury', title: 'TREASURY', sub: 'Kas Bendahara', bar: 'border-l-green-600' },
              ] as const).map((grp) => {
                const items = allTabs.filter((t) => {
                  if (t.category !== grp.key) return false;
                  if (!isSuperAdmin && t.superOnly) return false;
                  if (t.treasurerOnly && !canAccessTreasury) return false;
                  return true;
                });
                if (items.length === 0) return null;

                return (
                  <div key={grp.key} className="space-y-2.5">
                    <div className="flex items-baseline gap-2 border-b border-dotted border-slate-200 pb-1">
                      <span className="font-display font-bold text-xs tracking-widest text-[#262626]">
                        {grp.title}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400">
                        {grp.sub}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                      {items.map((tab) => {
                        const isActive = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              sound.playPop();
                              setCurrentCategory(tab.category);
                              setActiveTab(tab.id);
                              setIsMoreSheetOpen(false);
                            }}
                            className={`pl-3 py-1.5 border-l-2 text-left transition-transform duration-150 active:translate-x-0.5 cursor-pointer ${
                              isActive
                                ? 'border-l-blue-600 bg-blue-50/70 rounded-r-lg'
                                : `${grp.bar} hover:bg-[#F7F9FC] rounded-r-lg`
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className={`font-display text-sm font-bold leading-snug truncate ${isActive ? 'text-blue-700' : 'text-[#262626]'}`}>
                                {tab.label}
                              </span>
                              {Boolean(tab.badge && tab.badge > 0) && (
                                <span className="px-1.5 rounded-full bg-red-600 text-white text-[10px] font-bold shrink-0">
                                  {tab.badge}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Account & Security Actions */}
              <div className="pt-3 border-t border-dotted border-slate-300 grid grid-cols-2 gap-2">
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      setIsMoreSheetOpen(false);
                      onSuperAdminLock();
                    }}
                    className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-lg bg-yellow-50 text-[#262626] border border-yellow-300 text-xs font-bold cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-yellow-600" />
                    <span>Kunci Admin</span>
                  </button>
                )}

                {!isSuperAdmin && isTreasurer && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setIsMoreSheetOpen(false);
                        setRoleModal({ role: 'treasurer', mode: 'change_password' });
                      }}
                      className="flex items-center justify-center min-h-[42px] rounded-lg bg-green-50 text-green-700 border border-green-200 text-xs font-bold cursor-pointer"
                    >
                      Sandi Kas
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setIsMoreSheetOpen(false);
                        onRoleLock?.('treasurer');
                      }}
                      className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-lg bg-white text-slate-600 border border-slate-200 text-xs font-bold cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Kunci Kas</span>
                    </button>
                  </>
                )}

                {!isSuperAdmin && isSecretary && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setIsMoreSheetOpen(false);
                        setRoleModal({ role: 'secretary', mode: 'change_password' });
                      }}
                      className="flex items-center justify-center min-h-[42px] rounded-lg bg-sky-50 text-sky-700 border border-sky-200 text-xs font-bold cursor-pointer"
                    >
                      Sandi Sekre
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setIsMoreSheetOpen(false);
                        onRoleLock?.('secretary');
                      }}
                      className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-lg bg-white text-slate-600 border border-slate-200 text-xs font-bold cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Kunci Sekre</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setIsMoreSheetOpen(false);
                    onBackToStudent();
                  }}
                  className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-lg bg-white text-[#262626] border border-slate-200 text-xs font-bold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Ke Presensi</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setIsMoreSheetOpen(false);
                    onLogout();
                  }}
                  className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-lg bg-red-50 text-red-600 border border-red-200 text-xs font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout</span>
                </button>
              </div>
            </div>

            {/* Subtle Giant Brand Watermark (Madhouse Drawer Signature) */}
            <div className="relative z-0 px-5 pb-4 pt-2 border-t border-slate-100 select-none pointer-events-none overflow-hidden shrink-0">
              <div className="font-display font-extrabold text-[44px] leading-none tracking-wider text-blue-600/[0.06] whitespace-nowrap">
                EC SMEGA
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Shared Secret Modal for Bendahara & Sekretaris */}
      <RoleSecretModal
        role={roleModal?.role ?? null}
        mode={roleModal?.mode ?? 'login'}
        isSuperAdmin={isSuperAdmin}
        onClose={() => setRoleModal(null)}
        onSuccess={(role, token) => {
          if (roleModal?.mode === 'login' || !isSuperAdmin) {
            onRoleUnlock?.(role, token);
          }
        }}
      />

      {/* Super Admin Secret Modal */}
      <SuperAdminModal
        isOpen={isSuperModalOpen}
        onClose={() => setIsSuperModalOpen(false)}
        onSuccess={(sig) => {
          onSuperAdminUnlock(sig);
          setCurrentCategory('general');
          setActiveTab('session');
        }}
      />
    </div>
  );
};
