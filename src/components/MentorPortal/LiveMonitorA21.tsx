import React, { useState, useMemo, useEffect } from 'react';
import { 
  Users, 
  Clock, 
  Search, 
  UserCheck, 
  TrendingUp, 
  UserX, 
  FileText, 
  MessageSquare, 
  Copy, 
  Check,
  Zap,
  Calendar,
  X
} from 'lucide-react';
import { Member, Meeting, Attendance, TalentStar } from '../../types/database';
import { TactileButton } from '../TactileButton';
import { sound } from '../../lib/audio';
import { supabase } from '../../lib/supabase';
import {
  resolveAttendanceType,
  applyOptimisticAttendance,
  saveAttendanceStatus,
} from '../../lib/attendance';
import { LeaveRequestsPanel } from './LeaveRequestsPanel';

interface LiveMonitorA21Props {
  members: Member[];
  activeMeeting: Meeting | null;
  meetings?: Meeting[];
  attendances: Attendance[];
  talentStars?: TalentStar[];
  canReviewLeaves?: boolean;
  reviewerLabel?: string;
  onAttendanceChanged?: () => void;
}

export const LiveMonitorA21: React.FC<LiveMonitorA21Props> = ({
  members,
  activeMeeting,
  meetings = [],
  attendances,
  talentStars = [],
  canReviewLeaves = false,
  reviewerLabel = 'Sekretaris',
  onAttendanceChanged,
}) => {
  const [viewMode, setViewMode] = useState<'live' | 'leaves'>('live');
  const [pendingLeaveCount, setPendingLeaveCount] = useState(0);
  const [activeSubTab, setActiveSubTab] = useState<'absent' | 'present' | 'permit' | 'all'>('absent');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [copiedWA, setCopiedWA] = useState(false);
  const [waNotice, setWaNotice] = useState<string | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Available meetings sorted descending by date (including holiday meetings so mentors can monitor holiday status)
  const availableMeetings = useMemo(() => {
    return [...meetings].sort((a, b) => b.meeting_date.localeCompare(a.meeting_date));
  }, [meetings]);

  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(() => {
    return activeMeeting?.id || (availableMeetings.length > 0 ? availableMeetings[0].id : '');
  });

  // Target meeting for monitoring & quick-assist
  const targetMeeting = useMemo(() => {
    if (selectedMeetingId) {
      const found = availableMeetings.find((m) => m.id === selectedMeetingId);
      if (found) return found;
    }
    return activeMeeting || availableMeetings[0] || null;
  }, [selectedMeetingId, availableMeetings, activeMeeting]);

  // Scalable 2-Pill Anchor: Primary (Active/Latest), Previous (Last Week), and Older Archives
  const { primaryMeeting, previousMeeting, olderMeetings } = useMemo(() => {
    const active = activeMeeting || (availableMeetings.length > 0 ? availableMeetings[0] : null);
    const remaining = availableMeetings.filter((m) => m.id !== active?.id);
    const prev = remaining.length > 0 ? remaining[0] : null;
    const older = remaining.slice(1);
    return { primaryMeeting: active, previousMeeting: prev, olderMeetings: older };
  }, [activeMeeting, availableMeetings]);

  const isOlderSelected = useMemo(() => {
    return olderMeetings.some((m) => m.id === targetMeeting?.id);
  }, [olderMeetings, targetMeeting]);

  // 0ms Optimistic UI State for instant responsiveness
  const [optimisticAttendances, setOptimisticAttendances] = useState<Attendance[]>(attendances);

  useEffect(() => {
    setOptimisticAttendances(attendances);
  }, [attendances]);

  useEffect(() => {
    if (!targetMeeting?.id) {
      setPendingLeaveCount(0);
      return;
    }
    supabase
      .from('leave_requests')
      .select('id', { count: 'exact', head: true })
      .eq('meeting_id', targetMeeting.id)
      .eq('status', 'pending')
      .then(({ count }) => {
        if (typeof count === 'number') setPendingLeaveCount(count);
      });
  }, [targetMeeting?.id]);

  // Filter Angkatan 21 active students (101 members)
  const a21Students = useMemo(() => {
    return members.filter((m) => m.generation === 21 && m.status === 'active');
  }, [members]);

  // Target meeting attendances
  const currentAttendances = useMemo(() => {
    if (!targetMeeting) return [];
    return optimisticAttendances.filter((a) => a.meeting_id === targetMeeting.id);
  }, [optimisticAttendances, targetMeeting]);

  const attendedMap = useMemo(() => {
    const map = new Map<string, Attendance>();
    currentAttendances.forEach((a) => {
      map.set(a.member_id, a);
    });
    return map;
  }, [currentAttendances]);

  // Handle Quick Assist (Hadir Penuh, Setengah Sesi, & Izin Surat Fisik) - 0ms Optimistic UI
  const handleQuickAssist = async (student: Member, status: 'present' | 'half_permit' | 'permit') => {
    if (!targetMeeting) {
      sound.playError();
      setWaNotice('Belum ada sesi pertemuan yang dipilih!');
      setTimeout(() => setWaNotice(null), 3000);
      return;
    }

    sound.playSuccess();
    setActionLoadingId(student.id);

    const prev = [...optimisticAttendances];
    const existing = prev.find(
      (a) => a.meeting_id === targetMeeting.id && a.member_id === student.id
    );

    setOptimisticAttendances(
      applyOptimisticAttendance(prev, targetMeeting.id, student.id, status)
    );
    setWaNotice(
      status === 'permit'
        ? `✓ ${student.name} (${student.class_name}) dicatat Izin (Surat Fisik)!`
        : status === 'half_permit'
        ? `✓ ${student.name} (${student.class_name}) dicatat Hadir (Setengah Sesi)!`
        : `✓ ${student.name} (${student.class_name}) berhasil dicatat Hadir!`
    );
    setTimeout(() => setWaNotice(null), 3500);

    try {
      await saveAttendanceStatus(supabase, {
        meetingId: targetMeeting.id,
        memberId: student.id,
        status,
        existing,
      });
      if (onAttendanceChanged) onAttendanceChanged();
    } catch (err: any) {
      console.error('Error assisting attendance:', err);
      sound.playError();
      setOptimisticAttendances(prev);
      setWaNotice(`⚠️ Gagal menyimpan ke database: ${err?.message || 'Error'}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Cancel Assist (Batal Presensi / Kembali ke Alpa)
  const handleCancelAssist = async (student: Member) => {
    if (!targetMeeting) return;
    sound.playPop();
    setActionLoadingId(student.id);

    const prev = [...optimisticAttendances];
    setOptimisticAttendances(
      applyOptimisticAttendance(prev, targetMeeting.id, student.id, 'absent')
    );
    setWaNotice(`Status kehadiran ${student.name} telah dibatalkan.`);
    setTimeout(() => setWaNotice(null), 3000);

    try {
      await saveAttendanceStatus(supabase, {
        meetingId: targetMeeting.id,
        memberId: student.id,
        status: 'absent',
      });
      if (onAttendanceChanged) onAttendanceChanged();
    } catch (err: any) {
      console.error('Error canceling attendance:', err);
      sound.playError();
      setOptimisticAttendances(prev);
      setWaNotice(`⚠️ Gagal membatalkan: ${err?.message || 'Error'}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  const starsByMemberId = useMemo(() => {
    const map = new Map<string, number>();
    talentStars.forEach((s) => {
      map.set(s.member_id, (map.get(s.member_id) || 0) + 1);
    });
    return map;
  }, [talentStars]);

  // Lists: Hadir (Penuh + Setengah per Opsi B), Izin (Surat Fisik), and Belum Hadir / Alpa
  const presentStudents = useMemo(() => {
    return a21Students
      .filter((m) => {
        const att = attendedMap.get(m.id);
        if (!att) return false;
        const type = resolveAttendanceType(att);
        return type === 'present' || type === 'half_permit';
      })
      .sort((a, b) => a.class_name.localeCompare(b.class_name) || a.name.localeCompare(b.name));
  }, [a21Students, attendedMap]);

  const halfPermitCount = useMemo(() => {
    return a21Students.filter((m) => {
      const att = attendedMap.get(m.id);
      return att ? resolveAttendanceType(att) === 'half_permit' : false;
    }).length;
  }, [a21Students, attendedMap]);

  const permitStudents = useMemo(() => {
    return a21Students
      .filter((m) => {
        const att = attendedMap.get(m.id);
        return att ? resolveAttendanceType(att) === 'permit' : false;
      })
      .sort((a, b) => a.class_name.localeCompare(b.class_name) || a.name.localeCompare(b.name));
  }, [a21Students, attendedMap]);

  const absentStudents = useMemo(() => {
    if (targetMeeting?.is_holiday) return [];
    return a21Students
      .filter((m) => !attendedMap.has(m.id))
      .sort((a, b) => a.class_name.localeCompare(b.class_name) || a.name.localeCompare(b.name));
  }, [a21Students, attendedMap, targetMeeting?.is_holiday]);

  // Classes list
  const classList = useMemo(() => {
    const set = new Set(a21Students.map((m) => m.class_name));
    return Array.from(set).sort();
  }, [a21Students]);

  // Per-class stats
  const classStats = useMemo(() => {
    return classList.map((cls) => {
      const totalInClass = a21Students.filter((m) => m.class_name === cls).length;
      const presentInClass = presentStudents.filter((m) => m.class_name === cls).length;
      const permitInClass = permitStudents.filter((m) => m.class_name === cls).length;
      const effectiveCount = presentInClass + permitInClass;
      const percent = totalInClass > 0 ? Math.round((effectiveCount / totalInClass) * 100) : 0;
      return {
        className: cls,
        total: totalInClass,
        present: presentInClass,
        permit: permitInClass,
        percent,
      };
    });
  }, [classList, a21Students, presentStudents, permitStudents]);

  const totalStudents = a21Students.length;
  const presentCount = presentStudents.length;
  const permitCount = permitStudents.length;
  const absentCount = absentStudents.length;
  const effectiveCount = presentCount + permitCount;
  const overallPercent = totalStudents > 0 ? Math.round((effectiveCount / totalStudents) * 100) : 0;

  // Filtered lists for view
  const displayList = useMemo(() => {
    let source = targetMeeting?.is_holiday ? a21Students : absentStudents;
    if (activeSubTab === 'present') source = presentStudents;
    else if (activeSubTab === 'permit') source = permitStudents;
    else if (activeSubTab === 'all') source = a21Students;

    return source.filter((m) => {
      const matchClass = selectedClass === 'all' || m.class_name === selectedClass;
      const matchSearch =
        !searchQuery.trim() ||
        m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.class_name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchClass && matchSearch;
    });
  }, [activeSubTab, presentStudents, permitStudents, absentStudents, a21Students, selectedClass, searchQuery, targetMeeting?.is_holiday]);

  // 1-Click Copy Absent List to WhatsApp
  const handleCopyAbsentWA = () => {
    sound.playPop();

    if (targetMeeting?.is_holiday) {
      sound.playSuccess();
      const reason = targetMeeting.holiday_reason || 'Libur Kegiatan / Ujian Sekolah';
      const meetingTitle = targetMeeting.title || 'Sesi Pertemuan English Club';
      const meetingDate = targetMeeting.meeting_date 
        ? new Date(targetMeeting.meeting_date).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        : 'Hari Ini';

      const text = `📢 *PEMBERITAHUAN LIBUR — ENGLISH CLUB SMEGA*\n📅 *Sesi:* ${meetingTitle} (${meetingDate})\n🏖️ *Keterangan:* Sesi ini resmi diliburkan (${reason}).\n\n✨ Seluruh adik kelas Angkatan 21 tercatat LIBUR (0 Alpa). Selamat beristirahat! 🙏`;

      navigator.clipboard.writeText(text).then(() => {
        sound.playSuccess();
        setCopiedWA(true);
        setTimeout(() => setCopiedWA(false), 3000);
      });
      return;
    }

    if (absentStudents.length === 0) {
      sound.playSuccess();
      setWaNotice('Alhamdulillah, semua adik kelas pada sesi ini tercatat Hadir atau Izin resmi! 🎉');
      setTimeout(() => setWaNotice(null), 4000);
      return;
    }

    const meetingTitle = targetMeeting ? targetMeeting.title : 'Sesi Pertemuan English Club';
    const meetingDate = targetMeeting?.meeting_date 
      ? new Date(targetMeeting.meeting_date).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : 'Hari Ini';

    let text = `📢 *DAFTAR SISWA BELUM HADIR / ALPA — ENGLISH CLUB SMEGA*\n`;
    text += `📅 *Sesi:* ${meetingTitle} (${meetingDate})\n`;
    text += `👥 *Total Alpa:* ${absentStudents.length} Siswa\n\n`;
    text += `Berikut adik kelas Angkatan 21 yang tercatat *Tanpa Keterangan*:\n`;

    absentStudents.forEach((st, idx) => {
      text += `${idx + 1}. ${st.name} — *${st.class_name}*\n`;
    });

    text += `\n⚠️ *Perhatian:* Bagi adik kelas yang berhalangan hadir karena sakit/izin keperluan, wajib segera menyerahkan *Surat Izin Fisik resmi* langsung ke Kakak Kelas agar status tercatat Izin resmi di rapor. Terima kasih! 🙏✨`;

    navigator.clipboard.writeText(text).then(() => {
      sound.playSuccess();
      setCopiedWA(true);
      setTimeout(() => setCopiedWA(false), 3000);
    });
  };

  return (
    <div className="space-y-6">
      {/* Unified Sub-Tab Bar: Live & Bantu | ACC Izin Online */}
      <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-100 border border-slate-200">
        <button
          type="button"
          onClick={() => {
            sound.playPop();
            setViewMode('live');
          }}
          className={`py-2 px-3 rounded-xl text-xs font-black transition-colors cursor-pointer ${
            viewMode === 'live' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white/70'
          }`}
        >
          Live &amp; Bantu Absen
        </button>
        <button
          type="button"
          onClick={() => {
            sound.playPop();
            setViewMode('leaves');
          }}
          className={`py-2 px-3 rounded-xl text-xs font-black transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
            viewMode === 'leaves' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white/70'
          }`}
        >
          <span>ACC Izin Online</span>
          {pendingLeaveCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black">
              {pendingLeaveCount}
            </span>
          )}
        </button>
      </div>

      {viewMode === 'leaves' ? (
        <LeaveRequestsPanel
          members={members}
          targetMeeting={targetMeeting}
          canReview={canReviewLeaves}
          reviewerLabel={reviewerLabel}
          onPendingCountChange={setPendingLeaveCount}
          onApprovedAttendance={onAttendanceChanged}
        />
      ) : (
        <>
      {/* Hero Live Counter Card with Session Selector */}
      {targetMeeting?.is_holiday ? (
        <div className="p-6 rounded-3xl bg-gradient-to-br from-amber-600 via-rose-700 to-slate-900 text-white border-2 border-amber-500 shadow-[0_6px_0_0_#9a3412] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-200 bg-amber-950/80 px-2.5 py-0.5 rounded-md border border-amber-400/50">
                  🏖️ Status Pertemuan: Libur Resmi
                </span>
                <span className="text-[10px] font-black text-rose-200 bg-rose-950/80 px-2 py-0.5 rounded-md border border-rose-400/50">
                  Alasan: {targetMeeting.holiday_reason || 'PJJ / Libur Sekolah'}
                </span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                Pertemuan Diliburkan ({targetMeeting.title})
              </h2>

              <div className="pt-0.5 flex items-center gap-2">
                <span className="text-xs font-extrabold text-amber-100">
                  📅 Tanggal Sesi: <strong className="text-amber-300">{targetMeeting.meeting_date ? new Date(targetMeeting.meeting_date).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '-'}</strong>
                </span>
              </div>
              <p className="text-xs font-bold text-amber-200/90 pt-1">
                Pintu presensi adik kelas ditutup. Seluruh {totalStudents} siswa otomatis berstatus <strong>LIBUR (0 Alpa)</strong> dan tidak mengurangi persentase rapor.
              </p>
            </div>

            {/* Big Circular/Number Stats */}
            <div className="bg-slate-900/80 border-2 border-amber-400/50 rounded-3xl p-4 text-center min-w-[170px]">
              <div className="text-3xl sm:text-4xl font-black text-amber-300">
                {totalStudents} <span className="text-sm font-bold text-amber-100">/ {totalStudents}</span>
              </div>
              <p className="text-xs font-black text-amber-200 mt-0.5">
                🏖️ Tercatat Libur Resmi
              </p>
            </div>
          </div>

          {/* Dynamic Progress Bar for Holiday */}
          <div className="space-y-1.5">
            <div className="w-full h-4 bg-slate-900/80 rounded-full overflow-hidden border border-amber-400/50 p-0.5">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-orange-400 rounded-full transition-all duration-500 shadow-sm"
                style={{ width: '100%' }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold text-amber-100">
              <span>🏖️ Status: Seluruh Siswa Libur</span>
              <span>🟢 Hadir: 0</span>
              <span>🟡 Izin: 0</span>
              <span>🔴 Alpa: 0 Siswa</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-6 rounded-3xl bg-gradient-to-br from-blue-600 via-indigo-700 to-slate-900 text-white border-2 border-blue-900 shadow-[0_6px_0_0_#1e3a8a] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-blue-200 bg-blue-900/60 px-2.5 py-0.5 rounded-md border border-blue-500/40">
                  Cockpit Terpadu A21
                </span>
                <span className="text-[10px] font-black text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded-md border border-amber-500/40">
                  Pantau &amp; Bantu Absen / Izin
                </span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                Presensi Angkatan 21 (Adik Kelas)
              </h2>

              <div className="pt-0.5 flex items-center gap-2">
                <span className="text-xs font-extrabold text-blue-200">
                  📅 Sesi Dipantau: <strong className="text-amber-300">{targetMeeting?.title}</strong> ({targetMeeting?.meeting_date ? new Date(targetMeeting.meeting_date).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }) : '-'})
                </span>
              </div>
            </div>

            {/* Big Circular/Number Stats */}
            <div className="bg-blue-950/60 border-2 border-blue-400/40 rounded-3xl p-4 text-center min-w-[170px]">
              <div className="text-3xl sm:text-4xl font-black text-amber-300">
                {effectiveCount} <span className="text-sm font-bold text-blue-100">/ {totalStudents}</span>
              </div>
              <p className="text-xs font-black text-blue-200 mt-0.5">
                {overallPercent}% Kehadiran Efektif
              </p>
            </div>
          </div>

          {/* Dynamic Progress Bar */}
          <div className="space-y-1.5">
            <div className="w-full h-4 bg-blue-950/70 rounded-full overflow-hidden border border-blue-500/50 p-0.5">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 rounded-full transition-all duration-500 shadow-sm"
                style={{ width: `${overallPercent}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold text-blue-100">
              <span>
                🟢 Hadir: {presentCount}
                {halfPermitCount > 0 && (
                  <span className="text-sky-300 font-black ml-1">({halfPermitCount} setengah)</span>
                )}
              </span>
              <span>🟡 Izin (Surat): {permitCount}</span>
              <span>🔴 Belum Hadir: {absentCount}</span>
            </div>
          </div>
        </div>
      )}

      {/* 📅 BILAH KONTROL SESI TAKTIL (1-TAP SESI AKTIF VS SESI KEMARIN) */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200 shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                  Target Sesi Presensi &amp; Izin
                </h4>
                {targetMeeting?.id === activeMeeting?.id ? (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300">
                    🟢 Sesi Berjalan (Live)
                  </span>
                ) : (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                    📁 Sesi Lampau (Bisa Catat Izin Fisik)
                  </span>
                )}
              </div>
              <p className="text-[11px] font-bold text-slate-500">
                Aksi Hadir &amp; Izin yang kamu klik di bawah akan tersimpan ke pertemuan ini.
              </p>
            </div>
          </div>

          <div className="text-right">
            <span className="text-xs font-black text-slate-700 bg-slate-100 px-3 py-1 rounded-xl">
              {targetMeeting?.title}
            </span>
          </div>
        </div>

        {/* 1-Tap Pills & Scalable Archive Dropdown */}
        <div className="flex items-center gap-2 flex-wrap">
          {primaryMeeting && (
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setSelectedMeetingId(primaryMeeting.id);
              }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:translate-y-0.5 min-h-[44px] ${
                targetMeeting?.id === primaryMeeting.id
                  ? primaryMeeting.is_holiday
                    ? 'bg-amber-600 text-white shadow-[0_3px_0_0_#b45309]'
                    : 'bg-emerald-600 text-white shadow-[0_3px_0_0_#047857]'
                  : primaryMeeting.is_holiday
                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-2 border-amber-300 shadow-[0_2px_0_0_#fde68a]'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-2 border-emerald-200 shadow-[0_2px_0_0_#a7f3d0]'
              }`}
            >
              <span>
                {primaryMeeting.is_holiday ? '🏖️ [LIBUR] ' : primaryMeeting.is_active ? '🟢 ' : '📁 '}
                {primaryMeeting.is_active ? 'Sesi Aktif' : 'Sesi Terbaru'} (
                {new Date(primaryMeeting.meeting_date).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                })}
                )
              </span>
            </button>
          )}

          {previousMeeting && (
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setSelectedMeetingId(previousMeeting.id);
              }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:translate-y-0.5 min-h-[44px] ${
                targetMeeting?.id === previousMeeting.id
                  ? previousMeeting.is_holiday
                    ? 'bg-amber-600 text-white shadow-[0_3px_0_0_#b45309]'
                    : 'bg-amber-500 text-white shadow-[0_3px_0_0_#b45309]'
                  : previousMeeting.is_holiday
                  ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-2 border-amber-300 shadow-[0_2px_0_0_#fde68a]'
                  : 'bg-amber-50/70 hover:bg-amber-100 text-amber-900 border-2 border-amber-200 shadow-[0_2px_0_0_#fde68a]'
              }`}
            >
              <span>
                {previousMeeting.is_holiday ? '🏖️ [LIBUR] ' : '📄 '}
                Pekan Lalu (
                {new Date(previousMeeting.meeting_date).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                })}
                )
              </span>
            </button>
          )}

          {/* Clean Dropdown for Older Meetings */}
          {olderMeetings.length > 0 && (
            <div
              className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl border-2 transition-all min-h-[44px] ${
                isOlderSelected
                  ? 'bg-amber-500 text-white border-amber-600 shadow-[0_3px_0_0_#b45309]'
                  : 'bg-slate-50 text-slate-700 border-slate-300 hover:border-slate-400 shadow-[0_2px_0_0_#e2e8f0]'
              }`}
            >
              <Calendar className={`w-4 h-4 shrink-0 ${isOlderSelected ? 'text-white' : 'text-slate-500'}`} />
              <select
                value={isOlderSelected ? targetMeeting?.id : ''}
                onChange={(e) => {
                  if (e.target.value) {
                    sound.playPop();
                    setSelectedMeetingId(e.target.value);
                  }
                }}
                className={`bg-transparent text-xs sm:text-sm font-black focus:outline-none cursor-pointer max-w-[210px] truncate ${
                  isOlderSelected ? 'text-white font-black' : 'text-slate-800'
                }`}
              >
                <option value="" disabled className="text-slate-900 bg-white">
                  📁 Arsip Sesi Lainnya ({olderMeetings.length})...
                </option>
                {olderMeetings.map((m) => (
                  <option key={m.id} value={m.id} className="text-slate-900 bg-white">
                    {m.is_holiday ? '🏖️ [LIBUR] ' : ''}{m.title} ({new Date(m.meeting_date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Warning Toast if viewing a past meeting */}
        {targetMeeting?.id !== activeMeeting?.id && (
          <div className="p-3 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 text-xs font-bold flex items-center gap-2">
            <span className="text-base shrink-0">📂</span>
            <span>
              <strong>Mode Input Izin Sesi Lampau:</strong> Kamu sedang membuka pertemuan <u>{targetMeeting?.title}</u>. 
              Gunakan tombol <strong>[ 📄 Izin Surat ]</strong> pada adik kelas di bawah untuk menginput surat izin fisik yang terlambat dikumpulkan!
            </span>
          </div>
        )}
      </div>

      {/* 1-Click WhatsApp Broadcast Bar for Absent Students */}
      {targetMeeting?.is_holiday ? (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300/80 p-4 rounded-3xl shadow-[0_3px_0_0_#fde68a]">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="p-2.5 rounded-2xl bg-amber-600 text-white shadow-sm shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-black text-amber-950">
                Kirim Pengumuman Libur Eskul ke WhatsApp
              </h4>
              <p className="text-[11px] font-bold text-amber-800 mt-0.5">
                Sesi ini resmi diliburkan ({targetMeeting.holiday_reason || 'PJJ / Libur Sekolah'}). Seluruh adik kelas berstatus Libur (0 Alpa).
              </p>
            </div>
          </div>

          <TactileButton
            variant="amber"
            size="sm"
            onClick={handleCopyAbsentWA}
            className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-2 py-2 px-4"
          >
            {copiedWA ? <Check className="w-4 h-4 text-amber-900" /> : <Copy className="w-4 h-4" />}
            <span>{copiedWA ? '✓ Berhasil Disalin!' : '📋 Salin Info Libur (WA)'}</span>
          </TactileButton>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-gradient-to-r from-emerald-50 to-teal-50 border-2 border-emerald-300/80 p-4 rounded-3xl shadow-[0_3px_0_0_#a7f3d0]">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="p-2.5 rounded-2xl bg-emerald-600 text-white shadow-sm shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-black text-emerald-950">
                Salin Daftar Alpa / Bolos ke Grup WhatsApp
              </h4>
              <p className="text-[11px] font-bold text-emerald-700 mt-0.5">
                Tercatat <strong>{absentCount}</strong> adik kelas belum hadir tanpa keterangan pada sesi ini.
              </p>
            </div>
          </div>

          <TactileButton
            variant="emerald"
            size="sm"
            onClick={handleCopyAbsentWA}
            className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-2 py-2 px-4"
          >
            {copiedWA ? <Check className="w-4 h-4 text-amber-300" /> : <Copy className="w-4 h-4" />}
            <span>{copiedWA ? '✓ Berhasil Disalin!' : '📋 Salin Daftar Alpa (WA)'}</span>
          </TactileButton>
        </div>
      )}

      {waNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-100 border-2 border-emerald-400 text-emerald-950 text-xs font-black text-center shadow-[0_2px_0_0_#34d399] animate-fade-in">
          {waNotice}
        </div>
      )}

      {/* Class Breakdown Grid (Bento) */}
      <div className="bg-white p-5 rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] space-y-3">
        <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
          <TrendingUp className="w-4 h-4 text-emerald-600" />
          <span>Statistik Kehadiran Tiap Kelas</span>
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {classStats.map((cs) => (
            <div
              key={cs.className}
              onClick={() => {
                sound.playPop();
                setSelectedClass(selectedClass === cs.className ? 'all' : cs.className);
              }}
              className={`p-3 rounded-2xl border-2 cursor-pointer transition-all select-none ${
                selectedClass === cs.className
                  ? 'bg-emerald-50 border-emerald-500 shadow-[0_3px_0_0_#10b981]'
                  : 'bg-slate-50 border-slate-200 hover:bg-slate-100/80 shadow-[0_2px_0_0_#e2e8f0]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-extrabold text-xs text-slate-800 truncate">{cs.className}</span>
                <span className="text-[10px] font-black text-emerald-700">{cs.percent}%</span>
              </div>
              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-1.5">
                <div
                  className="h-full bg-emerald-500 rounded-full"
                  style={{ width: `${cs.percent}%` }}
                />
              </div>
              <div className="text-[10px] font-bold text-slate-500 mt-1 flex items-center justify-between">
                <span>H: {cs.present} | I: {cs.permit}</span>
                <span>/{cs.total}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Filter & Subtabs Bar */}
      <div className="bg-white p-4 rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] space-y-3">
        {/* Subtabs Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {targetMeeting?.is_holiday ? (
            <button
              onClick={() => {
                sound.playPop();
                setActiveSubTab('all');
              }}
              className="col-span-2 sm:col-span-4 py-2.5 px-4 rounded-2xl font-black text-xs bg-amber-500 text-white border-2 border-amber-600 shadow-[0_3px_0_0_#b45309] flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>🏖️</span>
              <span>Seluruh Siswa Berstatus Libur ({totalStudents} Siswa)</span>
            </button>
          ) : (
            <>
              <button
                onClick={() => {
                  sound.playPop();
                  setActiveSubTab('absent');
                }}
                className={`py-2 px-3 rounded-2xl font-black text-xs border-2 transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeSubTab === 'absent'
                    ? 'bg-rose-500 text-white border-rose-700 shadow-[0_3px_0_0_#b91c1c]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <UserX className="w-4 h-4" />
                <span>Belum ({absentCount})</span>
              </button>

              <button
                onClick={() => {
                  sound.playPop();
                  setActiveSubTab('present');
                }}
                className={`py-2 px-3 rounded-2xl font-black text-xs border-2 transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeSubTab === 'present'
                    ? 'bg-emerald-600 text-white border-emerald-800 shadow-[0_3px_0_0_#15803d]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <UserCheck className="w-4 h-4" />
                <span>Hadir ({presentCount})</span>
              </button>

              <button
                onClick={() => {
                  sound.playPop();
                  setActiveSubTab('permit');
                }}
                className={`py-2 px-3 rounded-2xl font-black text-xs border-2 transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeSubTab === 'permit'
                    ? 'bg-amber-500 text-white border-amber-700 shadow-[0_3px_0_0_#b45309]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Izin ({permitCount})</span>
              </button>

              <button
                onClick={() => {
                  sound.playPop();
                  setActiveSubTab('all');
                }}
                className={`py-2 px-3 rounded-2xl font-black text-xs border-2 transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeSubTab === 'all'
                    ? 'bg-blue-600 text-white border-blue-800 shadow-[0_3px_0_0_#1d4ed8]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Semua ({totalStudents})</span>
              </button>
            </>
          )}
        </div>

        {/* Search & Class Filter */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama adik kelas atau kelas..."
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:bg-white focus:border-slate-800 focus:outline-none transition-colors"
            />
          </div>

          <select
            value={selectedClass}
            onChange={(e) => {
              sound.playPop();
              setSelectedClass(e.target.value);
            }}
            className="px-3 py-2 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-black text-slate-700 focus:bg-white focus:border-slate-800 focus:outline-none"
          >
            <option value="all">Semua Kelas ({totalStudents})</option>
            {classList.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Students List */}
      <div className="space-y-2">
        {displayList.length === 0 ? (
          <div className="text-center py-10 bg-white rounded-3xl border-2 border-dashed border-slate-300 p-6">
            <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-black text-slate-600">
              Tidak ada siswa yang ditemukan pada filter ini.
            </p>
          </div>
        ) : (
          displayList.map((student) => {
            const hasRecord = attendedMap.has(student.id);
            const attendance = attendedMap.get(student.id);
            const attType = attendance ? resolveAttendanceType(attendance) : null;
            const isPermit = attType === 'permit';
            const isHalfPermit = attType === 'half_permit';
            const isPresent = attType === 'present' || isHalfPermit;

            return (
              <div
                key={student.id}
                className={`p-3.5 rounded-2xl border-2 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isHalfPermit
                    ? 'bg-sky-50/60 border-sky-200 shadow-[0_2px_0_0_#bae6fd]'
                    : isPresent
                    ? 'bg-emerald-50/50 border-emerald-200 shadow-[0_2px_0_0_#a7f3d0]'
                    : isPermit
                    ? 'bg-amber-50/50 border-amber-200 shadow-[0_2px_0_0_#fde68a]'
                    : 'bg-white border-slate-200 shadow-[0_2px_0_0_#e2e8f0]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-extrabold text-xs text-slate-900">{student.name}</h4>
                    <span className="px-2 py-0.2 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-black">
                      {student.class_name}
                    </span>

                    {(starsByMemberId.get(student.id) || 0) > 0 && (
                      <span 
                        className="px-1.5 py-0.2 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black inline-flex items-center gap-0.5"
                        title="Bintang Keaktifan Lomba"
                      >
                        <span>⭐</span>
                        <span>{starsByMemberId.get(student.id)}</span>
                      </span>
                    )}

                    {isHalfPermit && (
                      <span className="px-2 py-0.2 rounded-md bg-sky-100 text-sky-800 border border-sky-300 text-[10px] font-black">
                        🕒 Hadir (Setengah)
                      </span>
                    )}

                    {attType === 'present' && (
                      <span className="px-2 py-0.2 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black">
                        ✓ Hadir
                      </span>
                    )}

                    {isPermit && (
                      <span className="px-2 py-0.2 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-black">
                        📄 Izin (Surat Fisik)
                      </span>
                    )}
                  </div>

                  {hasRecord && attendance && (
                    <p className={`text-[10px] font-bold flex items-center gap-1 ${isPermit ? 'text-amber-700' : isHalfPermit ? 'text-sky-700' : 'text-emerald-700'}`}>
                      <Clock className="w-3 h-3" />
                      <span>Tercatat: {new Date(attendance.submitted_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB</span>
                      {attendance.feedback_rating && !isPermit && (
                        <span className="ml-1">
                          {attendance.feedback_rating === 'super_fun' ? '🤩' : attendance.feedback_rating === 'okay' ? '👍' : '😴'}
                        </span>
                      )}
                    </p>
                  )}
                </div>

                {/* Status & Quick 1-Click Action Buttons */}
                <div className="shrink-0 flex items-center gap-1.5 self-end sm:self-center flex-wrap">
                  {targetMeeting?.is_holiday ? (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black shadow-sm">
                      <span>🏖️</span>
                      <span>Libur Resmi</span>
                    </span>
                  ) : isHalfPermit ? (
                    <>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sky-100 text-sky-800 border border-sky-300 text-xs font-black">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Setengah</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleQuickAssist(student, 'present')}
                        disabled={actionLoadingId === student.id}
                        title="Ubah status jadi Hadir Penuh"
                        className="px-2 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-black transition-all cursor-pointer shadow-sm active:translate-y-[1px]"
                      >
                        ⚡ Jadi Penuh
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickAssist(student, 'permit')}
                        disabled={actionLoadingId === student.id}
                        title="Ubah status jadi Izin (Surat Fisik)"
                        className="px-2 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-black transition-all cursor-pointer shadow-sm active:translate-y-[1px]"
                      >
                        📄 Jadi Izin
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancelAssist(student)}
                        disabled={actionLoadingId === student.id}
                        title="Batalkan presensi (kembalikan ke belum hadir)"
                        className="p-1 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-700 border border-slate-200 text-xs transition-all cursor-pointer active:translate-y-[1px]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : attType === 'present' ? (
                    <>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-black">
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Hadir</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleQuickAssist(student, 'half_permit')}
                        disabled={actionLoadingId === student.id}
                        title="Ubah status jadi Hadir (Setengah Sesi)"
                        className="px-2 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 text-[11px] font-black transition-all cursor-pointer shadow-sm active:translate-y-[1px]"
                      >
                        🕒 Setengah
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickAssist(student, 'permit')}
                        disabled={actionLoadingId === student.id}
                        title="Ubah status jadi Izin (Surat Fisik)"
                        className="px-2 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-black transition-all cursor-pointer shadow-sm active:translate-y-[1px]"
                      >
                        📄 Jadi Izin
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancelAssist(student)}
                        disabled={actionLoadingId === student.id}
                        title="Batalkan presensi (kembalikan ke belum hadir)"
                        className="p-1 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-700 border border-slate-200 text-xs transition-all cursor-pointer active:translate-y-[1px]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : isPermit ? (
                    <>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-100 text-amber-800 border border-amber-300 text-xs font-black">
                        <FileText className="w-3.5 h-3.5" />
                        <span>Izin (Surat)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleQuickAssist(student, 'present')}
                        disabled={actionLoadingId === student.id}
                        title="Ubah status jadi Hadir"
                        className="px-2 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-black transition-all cursor-pointer shadow-sm active:translate-y-[1px]"
                      >
                        ⚡ Jadi Hadir
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancelAssist(student)}
                        disabled={actionLoadingId === student.id}
                        title="Batalkan status izin (kembalikan ke belum hadir)"
                        className="p-1 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-700 border border-slate-200 text-xs transition-all cursor-pointer active:translate-y-[1px]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <TactileButton
                        variant="emerald"
                        size="sm"
                        onClick={() => handleQuickAssist(student, 'present')}
                        disabled={actionLoadingId === student.id}
                        className="py-1 px-2.5 text-[11px] font-black"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Hadir</span>
                      </TactileButton>

                      <TactileButton
                        variant="blue"
                        size="sm"
                        onClick={() => handleQuickAssist(student, 'half_permit')}
                        disabled={actionLoadingId === student.id}
                        className="py-1 px-2.5 text-[11px] font-black"
                      >
                        <Clock className="w-3 h-3" />
                        <span>Setengah</span>
                      </TactileButton>

                      <TactileButton
                        variant="amber"
                        size="sm"
                        onClick={() => handleQuickAssist(student, 'permit')}
                        disabled={actionLoadingId === student.id}
                        className="py-1 px-2.5 text-[11px] font-black"
                      >
                        <FileText className="w-3 h-3" />
                        <span>Izin Surat</span>
                      </TactileButton>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
      </>
      )}
    </div>
  );
};
