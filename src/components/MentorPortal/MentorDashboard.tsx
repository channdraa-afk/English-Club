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
  LayoutGrid,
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
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-4 pt-3 sm:pt-5 pb-24 md:pb-8 space-y-3 sm:space-y-4">
      {/* Compact Top Bar */}
      <div className="surface-card flex items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4 sm:py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => {
              sound.playPop();
              onBackToStudent();
            }}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-blue-50/70 hover:bg-blue-100/70 text-blue-700 transition-colors shrink-0 cursor-pointer"
            title="Kembali ke Presensi Siswa"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div 
            onClick={handleSecretHeaderTap}
            className="min-w-0 cursor-pointer select-none"
            title={isSuperAdmin ? undefined : 'Portal Pengurus EC SMEGA'}
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-bold text-slate-800 text-sm sm:text-base leading-tight truncate">
                <span className="sm:hidden">{isSuperAdmin ? 'Super Admin' : 'Portal Pengurus'}</span>
                <span className="hidden sm:inline">{isSuperAdmin ? 'Pusat Komando Super Admin' : 'Portal Pengurus EC SMEGA'}</span>
              </h2>
              {isSuperAdmin && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold shrink-0">
                  <Crown className="w-3 h-3 text-amber-500" />
                  <span>Chandra</span>
                </span>
              )}
              {!isSuperAdmin && isTreasurer && (
                <span className="px-2 py-0.5 rounded-lg bg-teal-50 text-teal-700 border border-teal-200/80 text-[10px] font-bold shrink-0">
                  Bendahara
                </span>
              )}
              {!isSuperAdmin && isSecretary && (
                <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/80 text-[10px] font-bold shrink-0">
                  Sekretaris
                </span>
              )}
            </div>
            <p className="hidden sm:block text-[11px] font-medium text-slate-500 truncate">
              {isSuperAdmin
                ? 'Kendali penuh seluruh angkatan & sistem'
                : 'Menu khusus Angkatan 20 (presensi & struktur)'}
            </p>
          </div>
        </div>

        {/* Desktop Actions */}
        <div className="hidden md:flex items-center gap-1.5 shrink-0">
          {isSuperAdmin && (
            <button
              onClick={() => {
                sound.playPop();
                onSuperAdminLock();
              }}
              className="flex items-center gap-1.5 px-3 min-h-[34px] rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition-colors cursor-pointer"
              title="Kunci Akses Super Admin"
            >
              <Lock className="w-3.5 h-3.5 text-amber-500" />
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
                className="flex items-center px-2.5 min-h-[34px] rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Sandi Kas
              </button>
              <button
                onClick={() => {
                  sound.playPop();
                  onRoleLock?.('treasurer');
                }}
                className="flex items-center gap-1 px-2.5 min-h-[34px] rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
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
                className="flex items-center px-2.5 min-h-[34px] rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Sandi Sekre
              </button>
              <button
                onClick={() => {
                  sound.playPop();
                  onRoleLock?.('secretary');
                }}
                className="flex items-center gap-1 px-2.5 min-h-[34px] rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Kunci Sekre</span>
              </button>
            </>
          )}

          <button
            onClick={() => {
              sound.playPop();
              onLogout();
            }}
            className="flex items-center gap-1.5 px-3 min-h-[34px] rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/80 text-xs font-bold transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>

        {/* Mobile Compact Logout */}
        <button
          onClick={() => {
            sound.playPop();
            onLogout();
          }}
          className="md:hidden min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/80 shrink-0 cursor-pointer"
          aria-label="Logout"
          title="Logout"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>

      {/* Soft Bright Collapsible Token Strip (no harsh dark block, no duplicate Copy) */}
      {activeMeeting && (
        <div className="rounded-2xl bg-sky-50/90 border border-sky-200/80 text-slate-700 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setIsTokenExpanded((v) => !v);
              }}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
            >
              <span className="w-7 h-7 rounded-xl bg-white border border-sky-200 flex items-center justify-center shrink-0">
                <KeyRound className="w-3.5 h-3.5 text-sky-600" />
              </span>
              <span className="text-xs font-semibold text-slate-500 shrink-0">Token A21</span>
              {!isTokenExpanded && (
                <span className="font-bold text-sm tracking-wider text-blue-700 truncate">
                  {activeMeeting.is_holiday ? 'Libur' : activeMeeting.token || 'Belum diatur'}
                </span>
              )}
              <span className="ml-auto sm:ml-0 text-sky-600 shrink-0">
                {isTokenExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            {!isTokenExpanded && !activeMeeting.is_holiday && activeMeeting.token && (
              <button
                type="button"
                onClick={() => {
                  sound.playSuccess();
                  navigator.clipboard.writeText(activeMeeting.token || '');
                  setCopiedTokenNotice('Token Hadir Penuh disalin!');
                  setTimeout(() => setCopiedTokenNotice(null), 2200);
                }}
                className="inline-flex items-center gap-1 px-3 min-h-[32px] rounded-xl bg-white hover:bg-blue-50 text-blue-700 border border-sky-200 text-xs font-bold active:translate-y-0.5 transition-[transform,background-color] duration-100 cursor-pointer shrink-0"
              >
                <Copy className="w-3 h-3" />
                <span>Salin</span>
              </button>
            )}
          </div>

          {copiedTokenNotice && (
            <p className="px-3.5 pb-2 text-[11px] font-semibold text-blue-700">
              {copiedTokenNotice}
            </p>
          )}

          {isTokenExpanded && (
            <div className="px-3.5 pb-3.5 pt-2 border-t border-sky-200/70 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-slate-500">
                  {isSuperAdmin ? 'Semua token aktif hari ini' : 'Hanya lihat & salin'}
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white hover:bg-blue-50 text-blue-700 border border-sky-200 text-[11px] font-bold cursor-pointer"
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Ubah Token</span>
                  </button>
                )}
              </div>

              <div className={`grid grid-cols-1 ${isSuperAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2`}>
                {/* 1. Token Hadir Penuh A21 */}
                <div className="p-3 rounded-xl bg-white border border-sky-200/70 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold text-slate-500 block">
                      Hadir Penuh A21
                    </span>
                    <span className="text-base font-bold tracking-wider text-blue-700 truncate block">
                      {activeMeeting.is_holiday ? 'Libur' : activeMeeting.token || 'Belum diatur'}
                    </span>
                  </div>
                  {!activeMeeting.is_holiday && activeMeeting.token && (
                    <button
                      type="button"
                      onClick={() => {
                        sound.playSuccess();
                        navigator.clipboard.writeText(activeMeeting.token || '');
                        setCopiedTokenNotice('Token Hadir Penuh disalin!');
                        setTimeout(() => setCopiedTokenNotice(null), 2200);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      Salin
                    </button>
                  )}
                </div>

                {/* 2. Token Izin Setengah A21/A20 */}
                <div className="p-3 rounded-xl bg-white border border-sky-200/70 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold text-slate-500 block">
                      Izin Setengah (15:40+)
                    </span>
                    <span className="text-base font-bold tracking-wider text-sky-700 truncate block">
                      {activeMeeting.is_holiday ? 'Libur' : activeMeeting.half_token || 'Belum diatur'}
                    </span>
                  </div>
                  {!activeMeeting.is_holiday && activeMeeting.half_token && (
                    <button
                      type="button"
                      onClick={() => {
                        sound.playSuccess();
                        navigator.clipboard.writeText(activeMeeting.half_token || '');
                        setCopiedTokenNotice('Token Izin Setengah disalin!');
                        setTimeout(() => setCopiedTokenNotice(null), 2200);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200/80 text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      Salin
                    </button>
                  )}
                </div>

                {/* 3. Token Pengurus A20 (Khusus SuperAdmin) */}
                {isSuperAdmin && (
                  <div className="p-3 rounded-xl bg-white border border-amber-200/80 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold text-slate-500 block">
                        Pengurus A20
                      </span>
                      <span className="text-base font-bold tracking-wider text-amber-700 truncate block">
                        {activeMeeting.is_holiday ? 'Libur' : activeMeeting.mentor_token || mentorToken || 'Belum diatur'}
                      </span>
                    </div>
                    {!activeMeeting.is_holiday && (activeMeeting.mentor_token || mentorToken) && (
                      <button
                        type="button"
                        onClick={() => {
                          sound.playSuccess();
                          navigator.clipboard.writeText(activeMeeting.mentor_token || mentorToken || '');
                          setCopiedTokenNotice('Token Pengurus A20 disalin!');
                          setTimeout(() => setCopiedTokenNotice(null), 2200);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold cursor-pointer shrink-0"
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

      {/* Desktop Soft Segmented Category Switcher */}
      <div className="hidden md:flex items-center gap-1 bg-slate-100/80 p-1 rounded-2xl border border-slate-200/70">
        {isSuperAdmin && (
          <button
            onClick={() => {
              sound.playPop();
              setCurrentCategory('general');
              if (getTabCategory(activeTab) !== 'general') setActiveTab('session');
            }}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              currentCategory === 'general'
                ? 'bg-white text-blue-700 border border-blue-100 shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Umum
          </button>
        )}

        <button
          onClick={() => {
            sound.playPop();
            setCurrentCategory('a21');
            if (getTabCategory(activeTab) !== 'a21') setActiveTab('live_monitor');
          }}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
            currentCategory === 'a21'
              ? 'bg-white text-blue-700 border border-blue-100 shadow-sm'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          Adik Kelas (A21)
        </button>

        <button
          onClick={() => {
            sound.playPop();
            setCurrentCategory('a20');
            if (getTabCategory(activeTab) !== 'a20') setActiveTab('mentor_attendance');
          }}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
            currentCategory === 'a20'
              ? 'bg-white text-blue-700 border border-blue-100 shadow-sm'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          Pengurus (A20)
        </button>

        {canAccessTreasury && (
          <button
            onClick={() => {
              sound.playPop();
              setCurrentCategory('treasury');
              setActiveTab('treasury');
            }}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              currentCategory === 'treasury'
                ? 'bg-white text-blue-700 border border-blue-100 shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Kas
          </button>
        )}

        <button
          onClick={() => {
            sound.playPop();
            setCurrentCategory('all');
          }}
          className={`py-2 px-3 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1 ${
            currentCategory === 'all'
              ? 'bg-white text-blue-700 border border-blue-100 shadow-sm'
              : 'text-slate-500 hover:text-slate-800'
          }`}
          title="Tampilkan Semua Tab"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Semua</span>
        </button>
      </div>

      {/* Sub-Tab Strip (Soft harmonious blue tint, zero heavy clash) */}
      {visibleTabs.length > 1 && (
        <div className="relative flex items-center gap-1.5">
          {hasOverflow && (
            <button
              onClick={() => handleScrollTabs('left')}
              className="hidden md:flex p-2 rounded-xl bg-white hover:bg-blue-50/60 text-slate-600 border border-slate-200/80 shrink-0 cursor-pointer"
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
                  className={`flex items-center gap-1.5 px-3 sm:px-3.5 min-h-[36px] rounded-xl text-xs whitespace-nowrap transition-colors select-none cursor-pointer border ${
                    isActive
                      ? 'bg-blue-100/90 text-blue-800 border-blue-200 font-bold'
                      : 'bg-white text-slate-600 border-slate-200/70 hover:bg-blue-50/50 hover:text-blue-700 font-semibold'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {Boolean(tab.badge && tab.badge > 0) && (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold">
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
              className="hidden md:flex p-2 rounded-xl bg-white hover:bg-blue-50/60 text-slate-600 border border-slate-200/80 shrink-0 cursor-pointer"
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
            <div className="flex flex-col items-center justify-center p-12 bg-white rounded-3xl border-2 border-slate-200 text-slate-500 font-bold space-y-3">
              <div className="w-8 h-8 border-4 border-teal-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm">Memuat brankas kas...</p>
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
            <div className="flex flex-col items-center justify-center p-12 bg-white rounded-3xl border-2 border-slate-200 shadow-tactile text-slate-500 font-bold space-y-3">
              <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm">Memuat modul generator dokumen...</p>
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

      {/* Mobile Fixed Bottom Navigation Bar (Soft, Bright & Unified) */}
      <nav
        aria-label="Navigasi Portal Pengurus"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/80 pb-safe"
      >
        <div className="flex items-stretch justify-around px-1.5 py-1.5 gap-1">
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setCurrentCategory('general');
                if (getTabCategory(activeTab) !== 'general') setActiveTab('session');
              }}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[50px] rounded-2xl transition-colors cursor-pointer ${
                currentCategory === 'general' ? 'bg-blue-50 text-blue-700' : 'text-slate-500'
              }`}
            >
              <Sliders className="w-5 h-5" />
              <span className="text-[10px] font-bold">Umum</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setCurrentCategory('a21');
              if (getTabCategory(activeTab) !== 'a21') setActiveTab('live_monitor');
            }}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[50px] rounded-2xl transition-colors cursor-pointer ${
              currentCategory === 'a21' ? 'bg-blue-50 text-blue-700' : 'text-slate-500'
            }`}
          >
            <Radio className="w-5 h-5" />
            <span className="text-[10px] font-bold">A21</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setCurrentCategory('a20');
              if (getTabCategory(activeTab) !== 'a20') setActiveTab('mentor_attendance');
            }}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[50px] rounded-2xl transition-colors cursor-pointer ${
              currentCategory === 'a20' ? 'bg-blue-50 text-blue-700' : 'text-slate-500'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[10px] font-bold">A20</span>
          </button>

          {canAccessTreasury && (
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setCurrentCategory('treasury');
                setActiveTab('treasury');
              }}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[50px] rounded-2xl transition-colors cursor-pointer ${
                currentCategory === 'treasury' ? 'bg-blue-50 text-blue-700' : 'text-slate-500'
              }`}
            >
              <Wallet className="w-5 h-5" />
              <span className="text-[10px] font-bold">Kas</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setIsMoreSheetOpen(true);
            }}
            className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[50px] rounded-2xl transition-colors cursor-pointer ${
              isMoreSheetOpen ? 'bg-blue-50 text-blue-700' : 'text-slate-500'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
            <span className="text-[10px] font-bold">Menu</span>
            {isSuperAdmin && pendingRegsCount > 0 && (
              <span className="absolute top-2 right-[calc(50%-16px)] w-2 h-2 rounded-full bg-rose-400" />
            )}
          </button>
        </div>
      </nav>

      {/* Mobile Bottom Sheet: Full Navigation + Role/Account Actions */}
      {isMoreSheetOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex items-end bg-slate-900/35 backdrop-blur-[2px]"
          onClick={() => setIsMoreSheetOpen(false)}
        >
          <div
            className="w-full max-h-[82vh] overflow-y-auto bg-[#F6F9FF] rounded-t-3xl border-t border-blue-100 p-4 pb-safe space-y-4 animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Semua Menu Portal</h3>
                <p className="text-[11px] font-medium text-slate-500">Pilih fitur atau atur akses akun</p>
              </div>
              <button
                type="button"
                onClick={() => setIsMoreSheetOpen(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-600 cursor-pointer"
                aria-label="Tutup Menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {([
              { key: 'general', title: 'Umum' },
              { key: 'a21', title: 'Adik Kelas (A21)' },
              { key: 'a20', title: 'Pengurus (A20)' },
              { key: 'treasury', title: 'Kas Bendahara' },
            ] as const).map((grp) => {
              const items = allTabs.filter((t) => {
                if (t.category !== grp.key) return false;
                if (!isSuperAdmin && t.superOnly) return false;
                if (t.treasurerOnly && !canAccessTreasury) return false;
                return true;
              });
              if (items.length === 0) return null;

              return (
                <div key={grp.key} className="space-y-2">
                  <span className="text-[11px] font-semibold text-slate-500 px-1">
                    {grp.title}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {items.map((tab) => {
                      const Icon = tab.icon;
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
                          className={`flex items-center gap-2 px-3 min-h-[44px] rounded-xl text-xs border text-left cursor-pointer ${
                            isActive
                              ? 'bg-blue-100/90 text-blue-800 border-blue-200 font-bold'
                              : 'bg-white text-slate-700 border-slate-200/80 font-semibold'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{tab.label}</span>
                          {Boolean(tab.badge && tab.badge > 0) && (
                            <span className="ml-auto px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                              {tab.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div className="pt-2 border-t border-slate-200/80 grid grid-cols-2 gap-2">
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setIsMoreSheetOpen(false);
                    onSuperAdminLock();
                  }}
                  className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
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
                    className="flex items-center justify-center min-h-[42px] rounded-xl bg-teal-50 text-teal-700 border border-teal-200 text-xs font-bold cursor-pointer"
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
                    className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl bg-white text-slate-600 border border-slate-200 text-xs font-bold cursor-pointer"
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
                    className="flex items-center justify-center min-h-[42px] rounded-xl bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold cursor-pointer"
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
                    className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl bg-white text-slate-600 border border-slate-200 text-xs font-bold cursor-pointer"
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
                className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl bg-white text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer"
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
                className="flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl bg-rose-50 text-rose-600 border border-rose-200/80 text-xs font-bold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout</span>
              </button>
            </div>
          </div>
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
