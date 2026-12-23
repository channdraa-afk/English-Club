import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from './lib/supabase';
import { Member, Meeting, Attendance, Registration, TalentStar, BigEvent, GalleryItem, QuizSession } from './types/database';
import { Navbar } from './components/Navbar';
import { MemberAttendance } from './components/MemberAttendance';
import { WordOfTheDayModal } from './components/WordOfTheDayModal';
import { RegistrationModal } from './components/RegistrationModal';
import { MentorLogin } from './components/MentorPortal/MentorLogin';
import { LandingPage } from './components/LandingPage/LandingPage';
import { ArenaPlayer } from './components/Arena/ArenaPlayer';
import { SandboxBanner } from './components/SandboxBanner';
import { SandboxState } from './lib/sandbox';
import { SUPERADMIN_SESSION_KEY } from './components/MentorPortal/SuperAdminModal';
import { ROLE_SESSION_KEYS, RoleType } from './components/MentorPortal/RoleSecretModal';

const MentorDashboard = React.lazy(() =>
  import('./components/MentorPortal/MentorDashboard').then((m) => ({
    default: m.MentorDashboard,
  }))
);
import { sound } from './lib/audio';
import { RefreshCw, AlertCircle } from 'lucide-react';
import { isSessionActiveNow } from './lib/schedule';
import { safeStorage } from './lib/storage';

/**
 * Auto-retires zombie active quiz sessions older than 12 hours.
 * Guarantees that "KUIS EC ARENA (LIVE)" never hangs forever on the landing page
 * if mentors forget to close the session after extracurricular hours.
 */
function sanitizeActiveQuizSession(
  session: QuizSession | null,
  canCloseOnServer: boolean = false
): QuizSession | null {
  if (!session) return null;
  if (session.created_at) {
    const ageHours = (Date.now() - new Date(session.created_at).getTime()) / (1000 * 3600);
    if (ageHours > 12) {
      if (canCloseOnServer) {
        supabase
          .from('quiz_sessions')
          .update({ status: 'closed', closed_at: new Date().toISOString() })
          .eq('id', session.id)
          .then(() => {});
      }
      return null;
    }
  }
  return session;
}

export const App: React.FC = () => {
  const [members, setMembers] = useState<Member[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [talentStars, setTalentStars] = useState<TalentStar[]>([]);
  const [bigEvents, setBigEvents] = useState<BigEvent[]>([]);
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>([]);
  const [isRegistrationOpen, setIsRegistrationOpen] = useState(true);
  const [mentorPin, setMentorPin] = useState('');
  const [mentorToken, setMentorToken] = useState<string>('');
  const [activeQuizSession, setActiveQuizSession] = useState<QuizSession | null>(null);
  const [sandboxState, setSandboxState] = useState<SandboxState | null>(null);

  // Instant local cache read for zero-delay bypass detection
  const [isManualBypass, setIsManualBypass] = useState<boolean>(() => {
    return safeStorage.get('ec_manual_bypass') === 'true';
  });

  // Current active meeting (routed to Sandbox Meeting if Sandbox is ON)
  const isSandboxModeActive = Boolean(sandboxState?.is_active);
  const activeMeeting = useMemo(() => {
    return isSandboxModeActive
      ? (meetings.find((m) => m.token === 'COBA' || m.id === sandboxState?.meeting_id) || meetings.find((m) => m.is_active) || null)
      : (meetings.find((m) => m.is_active && m.token !== 'COBA' && !m.title.includes('[UJI COBA]')) || meetings.find((m) => m.token !== 'COBA' && !m.title.includes('[UJI COBA]')) || null);
  }, [meetings, isSandboxModeActive, sandboxState]);

  const isEffectiveBypass = isManualBypass || isSandboxModeActive;

  const [isLoading, setIsLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  // View state: 'landing' | 'student' | 'mentor' | 'arena' (Smart Time-Aware Auto-Route Engine)
  const [currentView, setCurrentView] = useState<'landing' | 'student' | 'mentor' | 'arena'>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.toLowerCase();
      const cachedBypass = safeStorage.get('ec_manual_bypass') === 'true';
      const isSessionActive = isSessionActiveNow(cachedBypass, 'student');

      if (hash === '#mentor') return 'mentor';
      if (hash === '#beranda') return 'landing';
      if (hash === '#arena' || hash === '#kuis') return 'arena';

      // If URL contains #absen or #presensi:
      if (hash === '#absen' || hash === '#presensi') {
        return 'student';
      }

      // If opening root URL without hash:
      if (isSessionActive) {
        window.location.hash = '#absen';
        return 'student';
      }
    }
    return 'landing';
  });
  const [isMentorLoggedIn, setIsMentorLoggedIn] = useState<boolean>(() => {
    return Boolean(
      safeStorage.get('ec_mentor_session_v2') ||
      safeStorage.get(SUPERADMIN_SESSION_KEY, 'session') ||
      safeStorage.get(SUPERADMIN_SESSION_KEY)
    );
  });
  const [isSuperAdmin, setIsSuperAdmin] = useState<boolean>(() => {
    return Boolean(safeStorage.get(SUPERADMIN_SESSION_KEY, 'session') || safeStorage.get(SUPERADMIN_SESSION_KEY));
  });
  const [isTreasurer, setIsTreasurer] = useState<boolean>(() => {
    return Boolean(safeStorage.get(ROLE_SESSION_KEYS.treasurer));
  });
  const [isSecretary, setIsSecretary] = useState<boolean>(() => {
    return Boolean(safeStorage.get(ROLE_SESSION_KEYS.secretary));
  });

  // Modals state
  const [isWordModalOpen, setIsWordModalOpen] = useState(false);
  const [successMember, setSuccessMember] = useState<Member | null>(null);
  const [successMeeting, setSuccessMeeting] = useState<Meeting | null>(null);
  const [successAttendanceType, setSuccessAttendanceType] = useState<'present' | 'half_permit'>('present');
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);

  // Check saved logins & cryptographically validate sessions against PostgreSQL RPC
  useEffect(() => {
    // 1. Kick legacy plain-text logins from all devices
    if (safeStorage.get('ec_mentor_auth')) {
      safeStorage.remove('ec_mentor_auth');
      setIsMentorLoggedIn(false);
    }
    if (safeStorage.get('ec_superadmin_auth')) {
      safeStorage.remove('ec_superadmin_auth');
      setIsSuperAdmin(false);
    }

    const validateActiveSessions = async () => {
      // 2. Super Admin Persistent Memory (Zero auto-kick: tetap aktif di perangkat Ketua sampai tombol Kunci ditekan)
      const savedSig = safeStorage.get(SUPERADMIN_SESSION_KEY, 'session') || safeStorage.get(SUPERADMIN_SESSION_KEY);
      if (savedSig) {
        setIsSuperAdmin(true);
      } else {
        setIsSuperAdmin(false);
      }

      // 3. Validate Mentor Session Token via server-side HMAC
      const savedMentor = safeStorage.get('ec_mentor_session_v2');
      if (savedSig) {
        // Super Admin always has full mentor privileges (immortal session)
        setIsMentorLoggedIn(true);
      } else if (savedMentor) {
        try {
          const { data: isMentorValid, error: mentorErr } = await supabase.rpc('validate_mentor_session', {
            token_input: savedMentor,
          });

          if (!mentorErr && isMentorValid) {
            setIsMentorLoggedIn(true);
          } else {
            // Token invalid or expired: purge
            safeStorage.remove('ec_mentor_session_v2');
            setIsMentorLoggedIn(false);
          }
        } catch {
          // Network error - maintain state from local storage without premature purge
          setIsMentorLoggedIn(Boolean(savedMentor));
        }
      } else {
        setIsMentorLoggedIn(false);
      }

      // 4. Validate persistent Treasurer & Secretary tokens (auto-revoked when password changes)
      for (const role of ['treasurer', 'secretary'] as const) {
        const savedRoleTok = safeStorage.get(ROLE_SESSION_KEYS[role]);
        const setter = role === 'treasurer' ? setIsTreasurer : setIsSecretary;
        if (!savedRoleTok) {
          setter(false);
          continue;
        }
        try {
          const { data: valid, error: roleErr } = await supabase.rpc('validate_role_session', {
            p_role: role,
            p_token: savedRoleTok,
          });
          if (!roleErr && valid) {
            setter(true);
          } else if (!roleErr && valid === false) {
            safeStorage.remove(ROLE_SESSION_KEYS[role]);
            setter(false);
          }
        } catch {
          // Keep cached device login while offline
          setter(true);
        }
      }
    };

    validateActiveSessions();
  }, [mentorPin]);

  // Listen for browser back/forward or hash change (#absen, #mentor, #beranda)
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash === '#absen' || hash === '#presensi') {
        setCurrentView('student');
      } else if (hash === '#mentor') {
        setCurrentView('mentor');
      } else if (hash === '#arena' || hash === '#kuis') {
        setCurrentView('arena');
      } else if (hash === '#beranda') {
        setCurrentView('landing');
      } else if (hash === '' || hash === '#') {
        if (isSessionActiveNow(isManualBypass, 'student')) {
          setCurrentView('student');
          window.location.hash = '#absen';
        } else {
          setCurrentView('landing');
        }
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [isManualBypass]);

  // Realtime subscription: sync bypass & settings instantly across all devices
  useEffect(() => {
    const channel = supabase
      .channel('realtime_app_settings')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings' },
        (payload: any) => {
          const row = payload.eventType === 'DELETE' ? payload.old : payload.new;
          if (!row || !row.key) return;

          if (row.key === 'manual_bypass') {
            const isBypass = Boolean(row.value);
            setIsManualBypass(isBypass);
            if (isBypass) {
              safeStorage.set('ec_manual_bypass', 'true');
              // If user is on root (empty hash), auto-open attendance
              const hash = window.location.hash.toLowerCase();
              if (hash === '' || hash === '#') {
                setCurrentView('student');
                window.location.hash = '#absen';
              }
            } else {
              safeStorage.remove('ec_manual_bypass');
            }
          } else if (row.key === 'registration_open') {
            setIsRegistrationOpen(Boolean(row.value));
          } else if (row.key === 'mentor_pin') {
            setMentorPin(typeof row.value === 'string' ? row.value : String(row.value));
          } else if (row.key === 'holiday_config') {
            const hConfig = row.value as any;
            if (hConfig && hConfig.meeting_date) {
              setMeetings((prev) =>
                prev.map((m) =>
                  m.meeting_date === hConfig.meeting_date
                    ? {
                        ...m,
                        is_holiday: typeof m.is_holiday === 'boolean' ? m.is_holiday : Boolean(hConfig.is_holiday),
                        holiday_reason: m.holiday_reason || hConfig.reason,
                      }
                    : m
                )
              );
            }
          } else if (row.key === 'sandbox_mode') {
            setSandboxState(payload.eventType === 'DELETE' ? null : ((row.value as SandboxState) || null));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Realtime subscription: sync active quiz session & sandbox mode via merged settings channel
  useEffect(() => {
    const quizChannel = supabase
      .channel('realtime_quiz_session_watcher')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quiz_sessions' },
        () => {
          const canClose = Boolean(
            safeStorage.get(SUPERADMIN_SESSION_KEY, 'session') ||
            safeStorage.get(SUPERADMIN_SESSION_KEY) ||
            safeStorage.get('ec_mentor_session_v2')
          );
          supabase
            .from('quiz_sessions')
            .select('*')
            .eq('status', 'active')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
            .then(({ data }) => setActiveQuizSession(sanitizeActiveQuizSession(data || null, canClose)));
        }
      )
      .subscribe();

    const meetingsChannel = supabase
      .channel('realtime_meetings_watcher')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meetings' },
        (payload: any) => {
          // Tangani event DELETE secara presisi (0ms instant removal)
          if (payload.eventType === 'DELETE') {
            const deletedId = payload.old?.id;
            if (deletedId) {
              setMeetings((prev) => prev.filter((m) => m.id !== deletedId));
            }
            return;
          }

          const row = payload.new;
          if (row && row.id) {
            const hasStaffAccess = Boolean(
              safeStorage.get(SUPERADMIN_SESSION_KEY, 'session') ||
              safeStorage.get(SUPERADMIN_SESSION_KEY) ||
              safeStorage.get('ec_mentor_session_v2')
            );
            let sanitizedRow = row;
            if (!hasStaffAccess) {
              sanitizedRow = { ...row };
              delete sanitizedRow.token;
              delete sanitizedRow.half_token;
              delete sanitizedRow.mentor_token;
            }
            setMeetings((prev) => {
              const exists = prev.some((m) => m.id === sanitizedRow.id);
              if (exists) {
                return prev.map((m) =>
                  m.id === sanitizedRow.id
                    ? { ...m, ...sanitizedRow }
                    : sanitizedRow.is_active
                      ? { ...m, is_active: false }
                      : m
                );
              } else {
                return [
                  sanitizedRow,
                  ...prev.map((m) => (sanitizedRow.is_active ? { ...m, is_active: false } : m)),
                ];
              }
            });
          }
        }
      )
      .subscribe();

    const arenaBroadcastChannel = supabase
      .channel('arena_global')
      .on('broadcast', { event: 'quiz_session_state' }, ({ payload }: any) => {
        setActiveQuizSession(payload?.session || null);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(quizChannel);
      supabase.removeChannel(arenaBroadcastChannel);
      supabase.removeChannel(meetingsChannel);
    };
  }, []);

  // Live Clock Ticker: checks every 15 seconds for Wednesday 15:40 WIB arrival, expiration, and quiz status sync
  useEffect(() => {
    const interval = setInterval(() => {
      const hash = window.location.hash.toLowerCase();
      const isActive = isSessionActiveNow(isManualBypass, 'student', activeMeeting);

      // Re-verify active quiz session to guarantee zero stale indicator across tabs
      supabase
        .from('quiz_sessions')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
        .then(
          ({ data }) => {
            const canClose = Boolean(
              safeStorage.get(SUPERADMIN_SESSION_KEY, 'session') ||
              safeStorage.get(SUPERADMIN_SESSION_KEY) ||
              safeStorage.get('ec_mentor_session_v2')
            );
            setActiveQuizSession(sanitizeActiveQuizSession(data || null, canClose));
          },
          () => {}
        );

      // If user is visiting root (empty hash), check if session just started
      if (hash === '' || hash === '#') {
        if (isActive) {
          setCurrentView('student');
          window.location.hash = '#absen';
        }
      }
    }, 15000);

    return () => clearInterval(interval);
  }, [isManualBypass, activeMeeting]);

  // Fetch all data from Supabase
  const fetchData = useCallback(async (isSilent = false) => {
    if (!isSilent) setIsLoading(true);
    setDbError(null);

    try {
      // 1. Fetch members
      const { data: memberData, error: memberErr } = await supabase
        .from('members')
        .select('*')
        .order('name');

      if (memberErr) throw memberErr;
      setMembers(memberData || []);

      // 2. Fetch meetings (Staff queries full columns under RLS; public gets sanitized RPC fields)
      const hasStaffAccess = Boolean(
        safeStorage.get(SUPERADMIN_SESSION_KEY, 'session') ||
        safeStorage.get(SUPERADMIN_SESSION_KEY) ||
        safeStorage.get('ec_mentor_session_v2')
      );

      let rawMeetings: Meeting[] = [];
      if (hasStaffAccess) {
        const { data: meetingData, error: meetingErr } = await supabase
          .from('meetings')
          .select('*')
          .order('meeting_date', { ascending: false });

        if (meetingErr) throw meetingErr;
        rawMeetings = (meetingData as Meeting[]) || [];
      }

      if (rawMeetings.length === 0) {
        const { data: publicMeetings, error: publicErr } = await supabase.rpc('get_public_meetings');
        if (publicErr) throw publicErr;
        rawMeetings = (publicMeetings as Meeting[]) || [];
      }

      // Sync active meeting's mentor_token in memory only when staff holds valid access
      const curActiveMeeting = rawMeetings.find((m) => m.is_active) || rawMeetings[0];
      if (hasStaffAccess && curActiveMeeting?.mentor_token) {
        setMentorToken(curActiveMeeting.mentor_token);
      } else if (!hasStaffAccess) {
        setMentorToken('');
        safeStorage.remove('ec_active_mentor_token');
      }

      // 3. Fetch attendances
      const { data: attendanceData, error: attErr } = await supabase
        .from('attendances')
        .select('*')
        .order('submitted_at', { ascending: false });

      if (attErr) throw attErr;
      setAttendances(attendanceData || []);

      // 4. Fetch registrations (Strictly scoped: Never load candidate data into public browser context)
      const hasSuperAdminAccess = Boolean(
        safeStorage.get(SUPERADMIN_SESSION_KEY, 'session') || safeStorage.get(SUPERADMIN_SESSION_KEY)
      );

      if (hasSuperAdminAccess) {
        const { data: regData } = await supabase
          .from('registrations')
          .select('*')
          .order('created_at', { ascending: false });

        setRegistrations(regData || []);
      } else {
        setRegistrations([]);
      }

      // 5. Fetch app_settings
      const { data: settingsData } = await supabase.from('app_settings').select('*');
      let holidayConfig: any = null;

      if (settingsData) {
        settingsData.forEach((s) => {
          if (s.key === 'registration_open') {
            setIsRegistrationOpen(Boolean(s.value));
          } else if (s.key === 'holiday_config') {
            holidayConfig = s.value;
          } else if (s.key === 'manual_bypass') {
            const bypassVal = Boolean(s.value);
            setIsManualBypass(bypassVal);
            if (bypassVal) {
              safeStorage.set('ec_manual_bypass', 'true');
            } else {
              safeStorage.remove('ec_manual_bypass');
            }
            if (typeof window !== 'undefined') {
              const hash = window.location.hash.toLowerCase();
              const isSessionActive = isSessionActiveNow(bypassVal, 'student');
              if (hash === '' || hash === '#') {
                if (isSessionActive) {
                  setCurrentView('student');
                  window.location.hash = '#absen';
                }
              }
            }
          } else if (s.key === 'talent_stars' && Array.isArray(s.value)) {
            setTalentStars(s.value);
          } else if (s.key === 'big_events' && Array.isArray(s.value)) {
            setBigEvents(s.value);
          } else if (s.key === 'gallery_items' && Array.isArray(s.value)) {
            setGalleryItems(s.value);
          } else if (s.key === 'sandbox_mode' && s.value) {
            setSandboxState(s.value as SandboxState);
          }
        });
      }

      // Primary SSOT: meetings table has native is_holiday & holiday_reason columns.
      // Only merge holiday_config as a legacy fallback if m.is_holiday is strictly undefined.
      if (holidayConfig && holidayConfig.meeting_date) {
        rawMeetings = rawMeetings.map((m) => {
          if (m.meeting_date === holidayConfig.meeting_date && (m.is_holiday === undefined || m.is_holiday === null)) {
            return {
              ...m,
              is_holiday: Boolean(holidayConfig.is_holiday),
              holiday_reason: holidayConfig.reason || m.holiday_reason,
            };
          }
          return m;
        });
      }
      setMeetings(rawMeetings);

      // 7. Fetch active quiz session if available
      try {
        const { data: qSession } = await supabase
          .from('quiz_sessions')
          .select('*')
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        setActiveQuizSession(sanitizeActiveQuizSession(qSession || null, hasStaffAccess));
      } catch {
        // Fallback null
      }
    } catch (err: any) {
      console.error('Error fetching Supabase data:', err);
      setDbError(err.message || 'Gagal memuat data dari Supabase.');
    } finally {
      if (!isSilent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Handlers
  const handleAttendanceSuccess = (
    member: Member,
    meeting: Meeting,
    attendanceType: 'present' | 'half_permit' = 'present'
  ) => {
    setSuccessMember(member);
    setSuccessMeeting(meeting);
    setSuccessAttendanceType(attendanceType);
    setIsWordModalOpen(true);
    fetchData(true); // Silent refresh
  };

  const handleMentorLoginSuccess = () => {
    setIsMentorLoggedIn(true);
    setCurrentView('mentor');
    fetchData(true);
  };

  const handleMentorLogout = () => {
    safeStorage.remove('ec_mentor_auth');
    safeStorage.remove('ec_mentor_session_v2');
    safeStorage.remove(SUPERADMIN_SESSION_KEY, 'session');
    safeStorage.remove(SUPERADMIN_SESSION_KEY);
    safeStorage.remove('ec_superadmin_auth');
    safeStorage.remove(ROLE_SESSION_KEYS.treasurer);
    safeStorage.remove(ROLE_SESSION_KEYS.secretary);
    safeStorage.remove('ec_saved_mentor_id');
    safeStorage.remove('ec_active_mentor_token');
    setMentorToken('');
    setIsMentorLoggedIn(false);
    setIsSuperAdmin(false);
    setIsTreasurer(false);
    setIsSecretary(false);
    setCurrentView('student');
    fetchData(true);
  };

  const handleSuperAdminUnlock = (signature?: string) => {
    setIsSuperAdmin(true);
    if (signature && signature.length >= 20) {
      safeStorage.set(SUPERADMIN_SESSION_KEY, signature, 'session');
      safeStorage.set(SUPERADMIN_SESSION_KEY, signature);
    }
    // Instantly load protected registrations now that credentials are valid
    fetchData(true);
  };

  const handleSuperAdminLock = () => {
    setIsSuperAdmin(false);
    setRegistrations([]);
    safeStorage.remove(SUPERADMIN_SESSION_KEY, 'session');
    safeStorage.remove(SUPERADMIN_SESSION_KEY);
    safeStorage.remove('ec_superadmin_auth');
  };

  const handleRoleUnlock = (role: RoleType, token: string) => {
    safeStorage.set(ROLE_SESSION_KEYS[role], token);
    if (role === 'treasurer') setIsTreasurer(true);
    else setIsSecretary(true);
  };

  const handleRoleLock = (role: RoleType) => {
    safeStorage.remove(ROLE_SESSION_KEYS[role]);
    if (role === 'treasurer') setIsTreasurer(false);
    else setIsSecretary(false);
  };

  const handleToggleRegistration = async (state: boolean) => {
    setIsRegistrationOpen(state);
    await supabase
      .from('app_settings')
      .upsert({ key: 'registration_open', value: state });
  };

  const handleMentorTokenUpdated = (tok: string) => {
    setMentorToken(tok);
  };

  const handleToggleManualBypass = async (state: boolean) => {
    setIsManualBypass(state);
    if (state) {
      safeStorage.set('ec_manual_bypass', 'true');
    } else {
      safeStorage.remove('ec_manual_bypass');
    }
    await supabase.from('app_settings').upsert({ key: 'manual_bypass', value: state });
  };

  const handleUpdateBigEvents = async (events: BigEvent[]) => {
    setBigEvents(events);
    try {
      await supabase.from('app_settings').upsert({ key: 'big_events', value: events });
    } catch (err) {
      console.error('Failed to save big_events:', err);
    }
  };

  const handleUpdateGalleryItems = async (items: GalleryItem[]) => {
    setGalleryItems(items);
    try {
      await supabase.from('app_settings').upsert({ key: 'gallery_items', value: items });
    } catch (err) {
      console.error('Failed to save gallery_items:', err);
    }
  };

  const handleAddTalentStar = async (newStar: Omit<TalentStar, 'id' | 'created_at'>) => {
    const star: TalentStar = {
      ...newStar,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    };

    const previous = talentStars;
    const updated = [...previous, star];
    setTalentStars(updated);

    try {
      const { error } = await supabase.from('app_settings').upsert({
        key: 'talent_stars',
        value: updated,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
    } catch (err) {
      setTalentStars(previous);
      throw err;
    }
  };

  const handleRemoveTalentStar = async (starId: string) => {
    const previous = talentStars;
    const updated = previous.filter((s) => s.id !== starId);
    setTalentStars(updated);

    try {
      const { error } = await supabase.from('app_settings').upsert({
        key: 'talent_stars',
        value: updated,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
    } catch (err) {
      setTalentStars(previous);
      throw err;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 selection:bg-blue-200 selection:text-blue-900">
      {/* Broadcast Sandbox & Maintenance Banner for everyone when active */}
      {isSandboxModeActive && (
        <SandboxBanner
          isSuperAdmin={isSuperAdmin}
          onSandboxDeactivated={() => {
            setSandboxState({ is_active: false });
            fetchData(true);
          }}
        />
      )}

      {/* If Landing View: Tampilkan Official Flagship Website EC SMEGA */}
      {currentView === 'landing' ? (
        <LandingPage
          activeMeeting={activeMeeting}
          isManualBypass={isEffectiveBypass}
          onOpenAttendance={() => {
            setCurrentView('student');
            window.location.hash = '#absen';
          }}
          onOpenMentor={() => {
            setCurrentView('mentor');
            window.location.hash = '#mentor';
          }}
          hasActiveQuiz={Boolean(activeQuizSession)}
          onOpenArena={() => {
            sound.playPop();
            setCurrentView('arena');
            window.location.hash = '#arena';
          }}
          membersCount={{
            a21: members.filter((m) => m.generation === 21 && m.status === 'active').length || 99,
            a20: members.filter((m) => m.generation === 20 && m.status === 'active').length || 59,
          }}
          isRegistrationOpen={isRegistrationOpen}
          isSuperAdmin={isSuperAdmin}
          onGoToMentorPortal={() => {
            setCurrentView('mentor');
            window.location.hash = '#mentor';
          }}
          onSuperAdminLock={handleSuperAdminLock}
          bigEvents={bigEvents}
          galleryItems={galleryItems}
          onUpdateBigEvents={handleUpdateBigEvents}
          onUpdateGalleryItems={handleUpdateGalleryItems}
        />
      ) : (
        <>
          {/* Navbar untuk Mode Presensi & Portal Pengurus */}
          <Navbar
            activeMeetingTitle={activeMeeting?.title}
            isMeetingActive={isSessionActiveNow(isEffectiveBypass, 'student')}
            onOpenMentor={() => {
              sound.playPop();
              setCurrentView('mentor');
              window.location.hash = '#mentor';
            }}
            onOpenRegister={() => {
              sound.playPop();
              setIsRegisterModalOpen(true);
            }}
            isRegistrationOpen={isRegistrationOpen}
            isMentorLoggedIn={isMentorLoggedIn}
            currentView={currentView}
            hasActiveQuiz={Boolean(activeQuizSession)}
            onOpenArena={() => {
              sound.playPop();
              setCurrentView('arena');
              window.location.hash = '#arena';
            }}
            onSwitchView={(v) => {
              setCurrentView(v);
              window.location.hash = v === 'mentor' ? '#mentor' : v === 'student' ? '#absen' : v === 'arena' ? '#arena' : '#beranda';
            }}
            onGoHome={() => {
              setCurrentView('landing');
              window.location.hash = '#beranda';
            }}
          />

          {/* Main Content Area */}
          <main className="flex-1">
            {isLoading && members.length === 0 ? (
              <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3 text-slate-400">
                <RefreshCw className="w-8 h-8 animate-spin text-emerald-500" />
                <p className="text-sm font-bold">Memuat Data English Club SMEGA...</p>
              </div>
            ) : dbError && members.length === 0 ? (
              <div className="max-w-md mx-auto px-4 py-12 text-center">
                <div className="p-6 rounded-3xl bg-amber-50 border-2 border-amber-300 shadow-[0_4px_0_0_#fcd34d] space-y-3">
                  <AlertCircle className="w-10 h-10 text-amber-600 mx-auto" />
                  <h3 className="text-base font-black text-amber-950">Inisialisasi Database Supabase</h3>
                  <p className="text-xs font-bold text-amber-800 leading-relaxed">
                    Tabel database belum dibuat di Supabase project kamu. Silakan jalankan skrip <code className="bg-white px-1.5 py-0.5 rounded border border-amber-300">supabase/setup_database.sql</code> di SQL Editor Supabase.
                  </p>
                  <button
                    onClick={() => fetchData()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-black shadow-[0_2px_0_0_#b45309] active:translate-y-0.5 transition-all"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Coba Muat Ulang</span>
                  </button>
                </div>
              </div>
            ) : currentView === 'arena' ? (
              <ArenaPlayer
                members={members}
                onBackToHome={() => {
                  setCurrentView('student');
                  window.location.hash = '#absen';
                }}
              />
            ) : currentView === 'student' ? (
              <div className="space-y-6">
                {activeQuizSession && (
                  <div className="max-w-md mx-auto px-4 pt-4">
                    <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-4 sm:p-5 rounded-3xl border-2 border-blue-800 shadow-[0_6px_0_0_#1e3a8a] text-white flex flex-col sm:flex-row items-center justify-between gap-3 animate-fade-in">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center font-black text-2xl shrink-0 shadow-inner">
                          🎮
                        </div>
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full text-blue-100 inline-block mb-0.5">
                            Kuis Live Sedang Dibuka!
                          </span>
                          <h4 className="text-sm font-black tracking-tight leading-tight">
                            EC Arena — Pekan Praktik
                          </h4>
                          <p className="text-xs font-medium text-blue-100">
                            Cek kode token yang ditulis mentor di papan tulis kelasmu
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          sound.playPop();
                          setCurrentView('arena');
                          window.location.hash = '#arena';
                        }}
                        className="w-full sm:w-auto px-4 py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs border-2 border-amber-600 shadow-[0_3px_0_0_#b45309] active:translate-y-0.5 transition-all cursor-pointer text-center"
                      >
                        Masuk Kuis Arena ➔
                      </button>
                    </div>
                  </div>
                )}

                <MemberAttendance
                  members={members}
                  activeMeeting={activeMeeting}
                  isManualBypass={isEffectiveBypass}
                  onAttendanceSuccess={handleAttendanceSuccess}
                />
              </div>
            ) : (isMentorLoggedIn || isSuperAdmin) ? (
              <React.Suspense
                fallback={
                  <div className="flex flex-col items-center justify-center py-24 gap-3 bg-white rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] p-8">
                    <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin" />
                    <p className="text-xs font-black text-slate-500 uppercase tracking-wider">
                      Memuat Portal Mentor SMEGA...
                    </p>
                  </div>
                }
              >
                <MentorDashboard
                  members={members}
                  meetings={meetings}
                  attendances={attendances}
                  activeMeeting={activeMeeting}
                  registrations={registrations}
                  isRegistrationOpen={isRegistrationOpen}
                  currentPin={mentorPin}
                  mentorToken={mentorToken}
                  onMentorTokenUpdated={handleMentorTokenUpdated}
                  isManualBypass={isEffectiveBypass}
                  onToggleManualBypass={handleToggleManualBypass}
                  isSuperAdmin={isSuperAdmin}
                  isTreasurer={isTreasurer}
                  isSecretary={isSecretary}
                  onSuperAdminUnlock={handleSuperAdminUnlock}
                  onSuperAdminLock={handleSuperAdminLock}
                  onRoleUnlock={handleRoleUnlock}
                  onRoleLock={handleRoleLock}
                  onMeetingUpdated={() => fetchData(true)}
                  onToggleRegistration={handleToggleRegistration}
                  onPinUpdated={(pin) => setMentorPin(pin)}
                  onAttendanceChanged={() => fetchData(true)}
                  onRefreshRegistrations={() => fetchData(true)}
                  onMemberAdded={() => fetchData(true)}
                  onQuizSessionChanged={(session) => setActiveQuizSession(session)}
                  talentStars={talentStars}
                  onAddTalentStar={handleAddTalentStar}
                  onRemoveTalentStar={handleRemoveTalentStar}
                  isSandboxActive={isSandboxModeActive}
                  onLogout={handleMentorLogout}
                  onBackToStudent={() => {
                    setCurrentView('student');
                    window.location.hash = '#absen';
                  }}
                />
              </React.Suspense>
            ) : (
              <MentorLogin
                currentPin={mentorPin}
                onLoginSuccess={handleMentorLoginSuccess}
                onBackToStudent={() => {
                  setCurrentView('student');
                  window.location.hash = '#absen';
                }}
              />
            )}
          </main>

          {/* Modals */}
          <WordOfTheDayModal
            isOpen={isWordModalOpen}
            onClose={() => setIsWordModalOpen(false)}
            member={successMember}
            meeting={successMeeting}
            attendanceType={successAttendanceType}
          />

          <RegistrationModal
            isOpen={isRegisterModalOpen}
            onClose={() => setIsRegisterModalOpen(false)}
          />

          {/* Clean Footer (Standard RPL Professional) */}
          <footer className="py-6 border-t-2 border-slate-200 bg-white text-center text-xs font-bold text-slate-400">
            <div className="max-w-xl mx-auto px-4 space-y-1">
              <p className="text-slate-600 font-extrabold flex items-center justify-center gap-1">
                English Club SMK Negeri 1 Purbalingga (SMEGA)
              </p>
              <p className="text-[11px] text-slate-400">
                Dikembangkan oleh Chandra (<a href="https://github.com/channdraa-afk" target="_blank" rel="noreferrer" className="text-emerald-600 hover:underline font-bold">@channdraa-afk</a>) — Ketua EC SMEGA.
              </p>
            </div>
          </footer>
        </>
      )}
    </div>
  );
};

export default App;
