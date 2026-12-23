import React, { useState, useMemo, useCallback } from 'react';
import { 
  ShieldAlert, 
  CheckCircle2, 
  AlertTriangle, 
  Star, 
  Calendar, 
  Search, 
  Download, 
  Users, 
  ArrowUpDown,
  CalendarCheck,
  Printer,
  MessageSquare,
  Copy,
  Check,
  Layers,
  Zap
} from 'lucide-react';
import { Member, Meeting, Attendance } from '../../types/database';
import { TactileButton } from '../TactileButton';
import { sound } from '../../lib/audio';
import { supabase } from '../../lib/supabase';
import { sanitizeCSV } from '../../lib/csv';
import { getWibMonthString } from '../../lib/schedule';
import { resolveAttendanceType, saveAttendanceStatus } from '../../lib/attendance';

interface MentorDisciplineRadarProps {
  members: Member[];
  meetings: Meeting[];
  attendances: Attendance[];
  isSuperAdmin?: boolean;
  onAttendanceChanged?: () => void;
}

export const MentorDisciplineRadar: React.FC<MentorDisciplineRadarProps> = ({
  members,
  meetings,
  attendances,
  isSuperAdmin = false,
  onAttendanceChanged,
}) => {
  const currentMonthStr = getWibMonthString();
  const [radarMode, setRadarMode] = useState<'monthly' | 'cumulative'>('monthly');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthStr);
  const [searchName, setSearchName] = useState('');
  const [selectedSie, setSelectedSie] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'critical' | 'warning' | 'safe'>('all');
  const [sortBy, setSortBy] = useState<'attention' | 'highest' | 'name'>('attention');
  const [copiedWA, setCopiedWA] = useState(false);
  const [waNotice, setWaNotice] = useState<string | null>(null);
  const [selectedMeetingIdForWA, setSelectedMeetingIdForWA] = useState<string>('');

  // 0ms Optimistic UI state for Super Admin A20 attendance toggle
  const [optimisticAttendance, setOptimisticAttendance] = useState<Record<string, boolean>>({});
  const [assistToast, setAssistToast] = useState<string | null>(null);

  // Filter only Angkatan 20 active mentors (59 members)
  const a20Mentors = useMemo(() => {
    return members.filter((m) => m.generation === 20 && m.status === 'active');
  }, [members]);

  // Helper to check if a mentor is present in a meeting (respecting 0ms optimistic state)
  const getMentorAttendanceRecord = useCallback(
    (meetingId: string, memberId: string) =>
      attendances.find((a) => a.meeting_id === meetingId && a.member_id === memberId),
    [attendances]
  );

  const isMentorPresentInMeeting = useCallback(
    (meetingId: string, memberId: string) => {
      const key = `${meetingId}_${memberId}`;
      if (key in optimisticAttendance) {
        return optimisticAttendance[key];
      }
      return Boolean(getMentorAttendanceRecord(meetingId, memberId));
    },
    [getMentorAttendanceRecord, optimisticAttendance]
  );

  // Super Admin 1-Click Toggle Attendance for A20 Mentor (preserves feedback via UPDATE/DELETE)
  const handleToggleMentorAttendance = async (mentor: Member, meeting: Meeting) => {
    if (!isSuperAdmin) return;
    const key = `${meeting.id}_${mentor.id}`;
    const existing = getMentorAttendanceRecord(meeting.id, mentor.id);
    const currentlyAttended = isMentorPresentInMeeting(meeting.id, mentor.id);
    const nextState = !currentlyAttended;

    // 0ms Optimistic Update
    setOptimisticAttendance((prev) => ({ ...prev, [key]: nextState }));
    if (nextState) {
      sound.playSuccess();
      setAssistToast(`✓ ${mentor.name} ditandai HADIR pada sesi ${meeting.meeting_date.slice(8)} (${meeting.title})`);
    } else {
      sound.playPop();
      setAssistToast(`✗ Kehadiran ${mentor.name} pada sesi ${meeting.meeting_date.slice(8)} dibatalkan`);
    }
    setTimeout(() => setAssistToast(null), 3500);

    try {
      await saveAttendanceStatus(supabase, {
        meetingId: meeting.id,
        memberId: mentor.id,
        status: nextState ? 'present' : 'absent',
        existing,
      });

      if (onAttendanceChanged) onAttendanceChanged();
    } catch (err: any) {
      console.error('Failed to toggle mentor attendance:', err);
      sound.playError();
      // Rollback optimistic state
      setOptimisticAttendance((prev) => ({ ...prev, [key]: currentlyAttended }));
      setAssistToast(`⚠️ Gagal menyimpan perubahan: ${err.message || 'Error database'}`);
    }
  };

  // Available months from meetings
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    meetings.forEach((m) => {
      if (m.meeting_date) set.add(m.meeting_date.slice(0, 7));
    });
    set.add(currentMonthStr);
    return Array.from(set).sort().reverse();
  }, [meetings, currentMonthStr]);

  // Meetings in the selected month
  const monthMeetings = useMemo(() => {
    return meetings
      .filter((m) => m.meeting_date && m.meeting_date.startsWith(selectedMonth))
      .sort((a, b) => a.meeting_date.localeCompare(b.meeting_date));
  }, [meetings, selectedMonth]);

  // Active non-holiday meetings in selected month
  const effectiveMeetings = useMemo(() => {
    return monthMeetings.filter((m) => !m.is_holiday);
  }, [monthMeetings]);

  // Official holiday meetings in selected month (eligible for shift quota dispensation)
  const holidayMeetings = useMemo(() => {
    return monthMeetings.filter((m) => m.is_holiday);
  }, [monthMeetings]);

  // All non-holiday meetings across the entire semester / year
  const allHeldMeetings = useMemo(() => {
    return meetings
      .filter((m) => m.meeting_date && !m.is_holiday)
      .sort((a, b) => a.meeting_date.localeCompare(b.meeting_date));
  }, [meetings]);

  // List of distinct sie sections
  const sieOptions = useMemo(() => {
    const list = [
      'Ketua', 'Wakil Ketua', 'Divisi', 'Sekretaris', 'Bendahara',
      'Pengajar', 'PDD', 'Sarpras', 'Humas', 'Kedisiplinan', 'Operasional', 'Kurikulum'
    ];
    return list;
  }, []);

  // 1. Compute evaluation per mentor for MONTHLY mode
  // Holiday sessions grant automatic +1 shift quota credit ("Dispen Libur") so mentors aren't penalized for school holidays
  const monthlyEvaluations = useMemo(() => {
    const holidayCount = holidayMeetings.length;

    return a20Mentors.map((mentor) => {
      const attendedMeetings = effectiveMeetings.filter((meeting) =>
        isMentorPresentInMeeting(meeting.id, mentor.id)
      );

      const physicalCount = attendedMeetings.length;
      const count = physicalCount + holidayCount;

      let status: 'critical' | 'warning' | 'safe' = 'safe';
      let statusLabel = 'Aman / Disiplin';
      let isOverachiever = false;

      if (count === 0) {
        status = 'critical';
        statusLabel = 'Kritis (0x Hadir)';
      } else if (count === 1) {
        status = 'warning';
        statusLabel = holidayCount > 0
          ? `Kurang 1 Sesi (${physicalCount} Hadir + ${holidayCount} Libur)`
          : 'Kurang 1 Sesi (1x)';
      } else if (count === 2) {
        status = 'safe';
        statusLabel = holidayCount > 0
          ? `Disiplin (${physicalCount} Hadir + ${holidayCount} Libur)`
          : 'Disiplin Sesuai Shift (2x)';
      } else {
        status = 'safe';
        isOverachiever = true;
        statusLabel = holidayCount > 0
          ? `Super Dedikasi (${physicalCount} Hadir + ${holidayCount} Libur)`
          : `Super Dedikasi (${count}x Hadir)`;
      }

      return {
        mentor,
        attendedMeetings,
        physicalCount,
        holidayCount,
        count,
        target: 2,
        totalMeetings: monthMeetings.length,
        status,
        statusLabel,
        isOverachiever,
        percent: monthMeetings.length > 0 ? Math.min(100, Math.round((count / Math.max(2, monthMeetings.length)) * 100)) : 100,
      };
    });
  }, [a20Mentors, effectiveMeetings, holidayMeetings, monthMeetings.length, isMentorPresentInMeeting]);

  // 2. Compute evaluation per mentor for CUMULATIVE / TAHUNAN mode
  const cumulativeEvaluations = useMemo(() => {
    const totalMeetings = allHeldMeetings.length;
    // Standard target: 50% attendance (since 2x out of 4 weeks = 50%)
    const targetMeetings = Math.ceil(totalMeetings * 0.5);

    return a20Mentors.map((mentor) => {
      const attendedMeetings = allHeldMeetings.filter((meeting) =>
        isMentorPresentInMeeting(meeting.id, mentor.id)
      );

      const count = attendedMeetings.length;
      const percent = totalMeetings > 0 ? Math.round((count / totalMeetings) * 100) : 100;

      let status: 'critical' | 'warning' | 'safe' = 'safe';
      let statusLabel = 'Disiplin Sesuai Kuota';
      let isOverachiever = false;

      if (count === 0) {
        status = 'critical';
        statusLabel = 'Kritis (0x Hadir)';
      } else if (percent < 50) {
        status = 'warning';
        statusLabel = `Kurang Kuota (${percent}%)`;
      } else if (percent >= 75) {
        status = 'safe';
        isOverachiever = true;
        statusLabel = `Super Dedikasi (${percent}%)`;
      } else {
        status = 'safe';
        statusLabel = `Disiplin Sesuai Shift (${percent}%)`;
      }

      return {
        mentor,
        attendedMeetings,
        physicalCount: count,
        holidayCount: 0,
        count,
        target: targetMeetings,
        totalMeetings,
        status,
        statusLabel,
        isOverachiever,
        percent,
      };
    });
  }, [a20Mentors, allHeldMeetings, isMentorPresentInMeeting]);

  // Active evaluations list based on selected mode
  const currentEvaluations = radarMode === 'monthly' ? monthlyEvaluations : cumulativeEvaluations;

  // KPI Statistics
  const stats = useMemo(() => {
    const total = currentEvaluations.length;
    const safeCount = currentEvaluations.filter((e) => e.status === 'safe').length;
    const warningCount = currentEvaluations.filter((e) => e.status === 'warning').length;
    const criticalCount = currentEvaluations.filter((e) => e.status === 'critical').length;
    const overachieverCount = currentEvaluations.filter((e) => e.isOverachiever).length;

    return {
      total,
      safeCount,
      warningCount,
      criticalCount,
      overachieverCount,
      complianceRate: total > 0 ? Math.round((safeCount / total) * 100) : 0,
    };
  }, [currentEvaluations]);

  // Filtered and Sorted list
  const filteredList = useMemo(() => {
    return currentEvaluations
      .filter((item) => {
        const matchesName =
          !searchName.trim() ||
          item.mentor.name.toLowerCase().includes(searchName.toLowerCase()) ||
          item.mentor.position.toLowerCase().includes(searchName.toLowerCase()) ||
          item.mentor.class_name.toLowerCase().includes(searchName.toLowerCase());

        const matchesSie =
          selectedSie === 'all' ||
          item.mentor.position.toLowerCase().includes(selectedSie.toLowerCase());

        const matchesStatus =
          selectedStatus === 'all' || item.status === selectedStatus;

        return matchesName && matchesSie && matchesStatus;
      })
      .sort((a, b) => {
        if (sortBy === 'attention') {
          // 0x first, then 1x / low attendance, then 2x+, then overachievers
          if (a.count !== b.count) return a.count - b.count;
          return a.mentor.name.localeCompare(b.mentor.name);
        }
        if (sortBy === 'highest') {
          if (a.count !== b.count) return b.count - a.count;
          return a.mentor.name.localeCompare(b.mentor.name);
        }
        return a.mentor.name.localeCompare(b.mentor.name);
      });
  }, [currentEvaluations, searchName, selectedSie, selectedStatus, sortBy]);

  // Meetings available for weekly WhatsApp evaluation
  const availableMeetingsForWA = useMemo(() => {
    if (radarMode === 'monthly') {
      return effectiveMeetings.length > 0 ? effectiveMeetings : allHeldMeetings;
    }
    return allHeldMeetings;
  }, [radarMode, effectiveMeetings, allHeldMeetings]);

  // Active meeting for WhatsApp
  const activeMeetingForWA = useMemo(() => {
    return (
      availableMeetingsForWA.find((m) => m.id === selectedMeetingIdForWA) ||
      availableMeetingsForWA[availableMeetingsForWA.length - 1] ||
      null
    );
  }, [availableMeetingsForWA, selectedMeetingIdForWA]);

  // Mentors attendance for the selected session
  const sessionAttendanceStats = useMemo(() => {
    if (!activeMeetingForWA) {
      return {
        presentList: [],
        absentList: [],
        presentCount: 0,
        absentCount: 0,
      };
    }

    const meetingId = activeMeetingForWA.id;
    const presentList: Member[] = [];
    const absentList: Member[] = [];

    a20Mentors.forEach((mentor) => {
      const hasAttended = isMentorPresentInMeeting(meetingId, mentor.id);
      if (hasAttended) {
        presentList.push(mentor);
      } else {
        absentList.push(mentor);
      }
    });

    // Sort by class and name
    absentList.sort((a, b) => a.class_name.localeCompare(b.class_name) || a.name.localeCompare(b.name));
    presentList.sort((a, b) => a.class_name.localeCompare(b.class_name) || a.name.localeCompare(b.name));

    return {
      presentList,
      absentList,
      presentCount: presentList.length,
      absentCount: absentList.length,
    };
  }, [activeMeetingForWA, a20Mentors, isMentorPresentInMeeting]);

  // 1-Click Copy Absent List for Selected Session / Date to WhatsApp for Kedis
  const handleCopyAbsentWA = () => {
    sound.playPop();
    if (!activeMeetingForWA) {
      sound.playError();
      setWaNotice('Belum ada sesi pertemuan yang tersedia untuk dievaluasi.');
      setTimeout(() => setWaNotice(null), 4000);
      return;
    }

    const { absentList, presentCount, absentCount } = sessionAttendanceStats;

    if (absentCount === 0) {
      sound.playSuccess();
      setWaNotice('Alhamdulillah, seluruh pengurus Angkatan 20 tercatat hadir pada agenda sesi ini! 🎉');
      setTimeout(() => setWaNotice(null), 4000);
      return;
    }

    const meetingDateFormatted = activeMeetingForWA.meeting_date
      ? new Date(activeMeetingForWA.meeting_date).toLocaleDateString('id-ID', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : 'Hari Ini';

    const meetingTitle = activeMeetingForWA.title || 'Agenda Pertemuan Eskul';

    let text = `📢 *KONFIRMASI KEHADIRAN PENGURUS A20 — ENGLISH CLUB SMEGA*\n`;
    text += `📅 *Sesi Pertemuan:* ${meetingTitle}\n`;
    text += `🗓️ *Hari/Tanggal:* ${meetingDateFormatted}\n`;
    text += `👥 *Belum Hadir / Belum Presensi:* ${absentCount} Pengurus (${presentCount} Hadir)\n\n`;
    text += `Berikut rekan pengurus Angkatan 20 yang tidak tercatat hadir pada agenda sesi ini:\n`;

    absentList.forEach((mentor, idx) => {
      text += `${idx + 1}. ${mentor.name} — *${mentor.position}* (${mentor.class_name})\n`;
    });

    text += `\n⚠️ *Catatan Sie Kedisiplinan:*
Bagi rekan-rekan pengurus di atas yang kemarin berhalangan hadir atau memiliki kendala mendesak/tugas sekolah, mohon segera memberikan konfirmasi kejelasan langsung ke Sie Kedisiplinan yaa agar rekap kehadiran shift tetap tercatat rapi. Terima kasih atas kerjasamanya! 🙏✨`;

    navigator.clipboard.writeText(text).then(() => {
      sound.playSuccess();
      setCopiedWA(true);
      setTimeout(() => setCopiedWA(false), 3000);
    });
  };

  // Handle Print PDF
  const handlePrintPdf = () => {
    sound.playPop();
    window.print();
  };

  // Export Monthly CSV (Standard Excel Windows Indonesia: ';' with UTF-8 BOM)
  const handleExportMonthlyCsv = () => {
    sound.playSuccess();

    const headers = [
      'No',
      'Nama Lengkap',
      'Kelas',
      'Jabatan / Sie',
      'Total Hadir',
      'Target Shift Bulanan',
      'Status Kedisiplinan',
      'Detail Tanggal Hadir',
    ];

    const rows = filteredList.map((item, idx) => {
      const datesStr = item.attendedMeetings.map((m) => m.meeting_date).join(' | ');
      const holidayNote = holidayMeetings.length > 0 ? ` (+${holidayMeetings.length} Dispen Libur)` : '';
      return [
        idx + 1,
        sanitizeCSV(item.mentor.name),
        sanitizeCSV(item.mentor.class_name),
        sanitizeCSV(item.mentor.position),
        sanitizeCSV(`${item.count} Sesi${holidayNote}`),
        '2 Pertemuan',
        sanitizeCSV(item.statusLabel),
        sanitizeCSV(datesStr || 'Belum Ada'),
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Radar_Kedisiplinan_A20_Bulanan_${selectedMonth}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export Cumulative Semester CSV
  const handleExportCumulativeCsv = () => {
    sound.playSuccess();

    const headers = [
      'No',
      'Nama Lengkap',
      'Kelas',
      'Jabatan / Sie',
      'Total Pertemuan Terlaksana',
      'Total Hadir',
      'Target Shift Minimal (50%)',
      'Persentase Kehadiran',
      'Status Dedikasi',
    ];

    const rows = filteredList.map((item, idx) => {
      return [
        idx + 1,
        sanitizeCSV(item.mentor.name),
        sanitizeCSV(item.mentor.class_name),
        sanitizeCSV(item.mentor.position),
        `${allHeldMeetings.length} Sesi`,
        `${item.count} Sesi`,
        `${item.target} Sesi`,
        `"${item.percent}%"`,
        sanitizeCSV(item.statusLabel),
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Radar_Kedisiplinan_A20_Kumulatif_${new Date().getFullYear()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const formatMonthTitle = (str: string) => {
    const [year, month] = str.split('-');
    const names = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    return `${names[parseInt(month, 10) - 1] || month} ${year}`;
  };

  return (
    <div className="space-y-6">
      {/* Printable Area Specific Styles - Locked to A4 Landscape, zero clipping */}
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 8mm 6mm;
          }
          html, body {
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body * {
            visibility: hidden;
          }
          #printable-discipline-radar, #printable-discipline-radar * {
            visibility: visible;
          }
          #printable-discipline-radar {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            background: white !important;
            display: block !important;
          }
          .no-print {
            display: none !important;
          }
          #printable-discipline-radar table {
            width: 100% !important;
            font-size: 8.5pt !important;
            border-collapse: collapse !important;
          }
          #printable-discipline-radar th, #printable-discipline-radar td {
            padding: 3px 5px !important;
          }
        }
      `}</style>

      {/* Mode Switcher Bar (Hidden in Print) */}
      <div className="no-print flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-2.5 rounded-3xl border-2 border-slate-200 shadow-sm">
        <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setRadarMode('monthly');
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-black transition-all cursor-pointer shrink-0 ${
              radarMode === 'monthly'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Rekap Bulanan (Shift 2x)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setRadarMode('cumulative');
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-black transition-all cursor-pointer shrink-0 ${
              radarMode === 'cumulative'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Rekap Kumulatif / Tahunan</span>
          </button>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
          <TactileButton variant="white" size="sm" onClick={handlePrintPdf}>
            <Printer className="w-3.5 h-3.5 text-slate-700" />
            <span>Cetak PDF Kedis</span>
          </TactileButton>

          <TactileButton
            variant={radarMode === 'cumulative' ? 'blue' : 'brand'}
            size="sm"
            onClick={radarMode === 'cumulative' ? handleExportCumulativeCsv : handleExportMonthlyCsv}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ekspor CSV ({radarMode === 'monthly' ? 'Bulanan' : 'Kumulatif'})</span>
          </TactileButton>
        </div>
      </div>

      {/* Top Banner (Hidden in Print) */}
      <div className="no-print p-6 rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white border-2 border-indigo-500 shadow-[0_6px_0_0_#312e81] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-2xl bg-indigo-500/30 text-indigo-300 border border-indigo-400/40">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-indigo-300">
                Pusat Kendali Kedisiplinan Pengurus
              </span>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight flex items-center gap-2 flex-wrap">
                <span>
                  {radarMode === 'monthly'
                    ? 'Radar Kedisiplinan Angkatan 20 (Bulanan)'
                    : 'Rekap Kedisiplinan Kumulatif Angkatan 20'}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 font-black border border-amber-300">
                  {radarMode === 'monthly' ? 'Target: 2x/Bulan' : `Target: 50% (${Math.ceil(allHeldMeetings.length * 0.5)} Sesi)`}
                </span>
              </h2>
            </div>
          </div>

          {/* Month Indicator in Header */}
          {radarMode === 'monthly' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-amber-300 bg-indigo-950/80 px-3.5 py-1.5 rounded-2xl border border-indigo-400/40 shadow-sm flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                <span>Bulan: {formatMonthTitle(selectedMonth)}</span>
              </span>
            </div>
          )}
        </div>

        <p className="text-xs font-bold text-indigo-200/90 leading-relaxed max-w-2xl">
          {radarMode === 'monthly' ? (
            <>
              Aturan Shift Chandra: Setiap Sie mengirimkan 50% anggota per minggu (fleksibel hadir 2 minggu berturut-turut). 
              Selama dalam sebulan hadir minimal <strong>2 kali pertemuan aktif</strong>, status pengurus dinyatakan <strong>AMAN</strong>.
            </>
          ) : (
            <>
              Rekapitulasi Akumulasi: Menghitung persentase keaktifan seluruh sesi yang telah terlaksana sepanjang semester. 
              Pengurus dengan kehadiran <strong>≥50%</strong> dinyatakan <strong>DISIPLIN</strong>, dan <strong>≥75%</strong> dinyatakan <strong>SUPER DEDIKASI</strong>.
            </>
          )}
        </p>

        <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] font-bold text-indigo-200">
          <span className="flex items-center gap-1 bg-indigo-800/60 px-2.5 py-1 rounded-xl border border-indigo-600/50">
            <CalendarCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {radarMode === 'monthly'
                ? `Pertemuan Aktif Bulan Ini: ${effectiveMeetings.length} Sesi`
                : `Total Pertemuan Terlaksana Semester Ini: ${allHeldMeetings.length} Sesi`}
            </span>
          </span>
          {radarMode === 'monthly' && holidayMeetings.length > 0 && (
            <span className="flex items-center gap-1 bg-amber-500/20 text-amber-200 px-2.5 py-1 rounded-xl border border-amber-400/40" title="Sesi libur sekolah otomatis dihitung sebagai dispensasi kuota shift agar pengurus tidak dirugikan">
              <span className="text-xs">🏖️</span>
              <span>{holidayMeetings.length} Sesi Libur (Dispen Kuota Shift)</span>
            </span>
          )}
        </div>
      </div>

      {/* 🍂 BILAH PEMILIH BULAN TAKTIL (UNTUK KEDIS) */}
      {radarMode === 'monthly' && (
        <div className="no-print bg-white p-4 sm:p-5 rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200 shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                  Pilih Bulan Periode Evaluasi Kedisiplinan
                </h4>
                <p className="text-[11px] font-bold text-slate-500">
                  Target kuota shift: minimal 2x kehadiran per bulan aktif
                </p>
              </div>
            </div>

            <span className="text-xs font-black text-indigo-900 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-xl">
              📅 Periode Aktif: {formatMonthTitle(selectedMonth)}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {availableMonths.slice(0, 3).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  sound.playPop();
                  setSelectedMonth(m);
                }}
                className={`px-4 py-2.5 rounded-2xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:translate-y-0.5 ${
                  selectedMonth === m
                    ? 'bg-indigo-900 text-white shadow-[0_3px_0_0_#1e1b4b]'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-2 border-slate-200 shadow-[0_2px_0_0_#cbd5e1]'
                }`}
              >
                <span>📅 {formatMonthTitle(m)}</span>
              </button>
            ))}

            {availableMonths.length > 3 && (
              <div className="flex items-center gap-1.5 bg-slate-50 border-2 border-slate-300 rounded-2xl px-3 py-2">
                <span className="text-[10px] font-black uppercase text-slate-500">Bulan Lain:</span>
                <select
                  value={selectedMonth}
                  onChange={(e) => {
                    sound.playPop();
                    setSelectedMonth(e.target.value);
                  }}
                  className="bg-transparent text-slate-800 text-xs font-black focus:outline-none cursor-pointer"
                >
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthTitle(m)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {/* WhatsApp Broadcast Banner for Kedis (Per Minggu / Per Tanggal Sesi) */}
      <div className="no-print p-4 rounded-3xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-500/10 border-2 border-emerald-300 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-xs font-black text-emerald-950 uppercase tracking-wide">
                Teguran WhatsApp Sie Kedisiplinan (Kedis)
              </h4>
              <span className="px-2 py-0.5 rounded-lg bg-emerald-200/60 text-emerald-900 border border-emerald-300 text-[10px] font-black">
                Evaluasi Per Sesi Minggu
              </span>
            </div>
            <p className="text-[11px] font-bold text-emerald-800 leading-snug">
              {activeMeetingForWA ? (
                <>
                  Sesi: <strong>{activeMeetingForWA.meeting_date ? new Date(activeMeetingForWA.meeting_date).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }) : '-'}</strong> • Hadir: <strong>{sessionAttendanceStats.presentCount}</strong> • Belum Hadir / Perlu Konfirmasi: <strong className="text-rose-700">{sessionAttendanceStats.absentCount} Pengurus</strong>
                </>
              ) : (
                'Belum ada pertemuan yang dapat dievaluasi.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          {/* Meeting Selector for WA */}
          {availableMeetingsForWA.length > 0 && (
            <div className="flex items-center gap-2 bg-white border-2 border-emerald-400 rounded-2xl px-3 py-2 shadow-sm min-h-[44px]">
              <Calendar className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-[10px] font-black uppercase text-emerald-800 shrink-0">Sesi Evaluasi:</span>
              <select
                value={activeMeetingForWA?.id || ''}
                onChange={(e) => {
                  sound.playPop();
                  setSelectedMeetingIdForWA(e.target.value);
                }}
                className="bg-transparent text-slate-900 text-xs sm:text-sm font-black focus:outline-none cursor-pointer max-w-[240px] truncate"
              >
                {availableMeetingsForWA.map((m) => {
                  const dateStr = m.meeting_date
                    ? new Date(m.meeting_date).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })
                    : m.id;
                  return (
                    <option key={m.id} value={m.id}>
                      {dateStr} — {m.title || 'Sesi Eskul'}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Copy WA Button */}
          <TactileButton
            onClick={handleCopyAbsentWA}
            variant="brand"
            size="sm"
            className="py-2.5 px-4 text-xs font-black shrink-0 justify-center min-h-[44px]"
            disabled={!activeMeetingForWA || sessionAttendanceStats.absentCount === 0}
          >
            {copiedWA ? (
              <>
                <Check className="w-4 h-4 text-white" />
                <span>Tersalin ke WhatsApp!</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Salin Belum Hadir (WA)</span>
              </>
            )}
          </TactileButton>
        </div>
      </div>

      {waNotice && (
        <div className="no-print p-3.5 rounded-2xl bg-emerald-100 border-2 border-emerald-400 text-emerald-950 text-xs font-black text-center shadow-[0_2px_0_0_#34d399] animate-fade-in">
          {waNotice}
        </div>
      )}

      {/* KPI Cards Grid (Interactive 1-Click Status Filter) */}
      <div className="no-print space-y-1.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
            Klik Kartu Untuk Menyaring Status Pengurus:
          </span>
          {selectedStatus !== 'all' && (
            <button
              onClick={() => {
                sound.playPop();
                setSelectedStatus('all');
              }}
              className="text-[11px] font-black text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
            >
              Reset ke Semua Pengurus ({stats.total})
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Safe / Disciplined */}
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setSelectedStatus(selectedStatus === 'safe' ? 'all' : 'safe');
            }}
            className={`p-4 rounded-3xl border-2 text-left transition-all active:translate-y-1 cursor-pointer ${
              selectedStatus === 'safe'
                ? 'bg-emerald-100 border-emerald-600 shadow-[0_2px_0_0_#059669] ring-2 ring-emerald-400'
                : 'bg-emerald-50 border-emerald-300 shadow-[0_4px_0_0_#86efac] hover:border-emerald-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                Aman / Disiplin
              </span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-emerald-950">
              {stats.safeCount} <span className="text-xs font-bold text-emerald-700">/ {stats.total}</span>
            </div>
            <p className="text-[10px] font-extrabold text-emerald-700">
              {stats.complianceRate}% Memenuhi Kuota ({radarMode === 'monthly' ? '≥2x' : '≥50%'})
            </p>
          </button>

          {/* Overachievers */}
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setSelectedStatus(selectedStatus === 'safe' ? 'all' : 'safe');
            }}
            className={`p-4 rounded-3xl border-2 text-left transition-all active:translate-y-1 cursor-pointer ${
              selectedStatus === 'safe'
                ? 'bg-amber-100 border-amber-600 shadow-[0_2px_0_0_#d97706]'
                : 'bg-amber-50 border-amber-300 shadow-[0_4px_0_0_#fde047] hover:border-amber-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-800">
                Super Dedikasi
              </span>
              <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-amber-950">
              {stats.overachieverCount} <span className="text-xs font-bold text-amber-700">Orang</span>
            </div>
            <p className="text-[10px] font-extrabold text-amber-700">
              {radarMode === 'monthly' ? 'Hadir Lebih dari Kuota (>2x)' : 'Kehadiran Prima (≥75%)'}
            </p>
          </button>

          {/* Warning (1x / <50%) */}
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setSelectedStatus(selectedStatus === 'warning' ? 'all' : 'warning');
            }}
            className={`p-4 rounded-3xl border-2 text-left transition-all active:translate-y-1 cursor-pointer ${
              selectedStatus === 'warning'
                ? 'bg-yellow-100 border-yellow-600 shadow-[0_2px_0_0_#ca8a04] ring-2 ring-yellow-400'
                : 'bg-yellow-50 border-yellow-300 shadow-[0_4px_0_0_#fef08a] hover:border-yellow-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-yellow-800">
                {radarMode === 'monthly' ? 'Kurang 1 Sesi' : 'Di Bawah Kuota'}
              </span>
              <AlertTriangle className="w-4 h-4 text-yellow-600" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-yellow-950">
              {stats.warningCount} <span className="text-xs font-bold text-yellow-700">Orang</span>
            </div>
            <p className="text-[10px] font-extrabold text-yellow-700">
              {radarMode === 'monthly' ? 'Baru Hadir 1x (Perlu 1x Lagi)' : 'Kehadiran di Bawah 50%'}
            </p>
          </button>

          {/* Critical (0x) */}
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setSelectedStatus(selectedStatus === 'critical' ? 'all' : 'critical');
            }}
            className={`p-4 rounded-3xl border-2 text-left transition-all active:translate-y-1 cursor-pointer ${
              selectedStatus === 'critical'
                ? 'bg-rose-100 border-rose-600 shadow-[0_2px_0_0_#e11d48] ring-2 ring-rose-400'
                : 'bg-rose-50 border-rose-300 shadow-[0_4px_0_0_#fca5a5] hover:border-rose-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-rose-800">
                Kritis / 0 Hadir
              </span>
              <ShieldAlert className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-rose-950">
              {stats.criticalCount} <span className="text-xs font-bold text-rose-700">Orang</span>
            </div>
            <p className="text-[10px] font-extrabold text-rose-700">
              Klik untuk Filter Pengurus Kritis
            </p>
          </button>
        </div>
      </div>

      {/* Control Bar: Filters & Export (Hidden in Print) */}
      <div className="no-print bg-white p-4 rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchName}
              onChange={(e) => setSearchName(e.target.value)}
              placeholder="Cari nama pengurus, sie, atau kelas..."
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:bg-white focus:border-slate-800 focus:outline-none transition-colors"
            />
          </div>

          {/* Sie Filter */}
          <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
            <select
              value={selectedSie}
              onChange={(e) => {
                sound.playPop();
                setSelectedSie(e.target.value);
              }}
              className="px-3 py-2 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-black text-slate-700 focus:bg-white focus:border-slate-800 focus:outline-none"
            >
              <option value="all">Semua Sie & BPH</option>
              {sieOptions.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            {/* Status Filter */}
            <select
              value={selectedStatus}
              onChange={(e) => {
                sound.playPop();
                setSelectedStatus(e.target.value as any);
              }}
              className="px-3 py-2 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-black text-slate-700 focus:bg-white focus:border-slate-800 focus:outline-none"
            >
              <option value="all">Semua Status</option>
              <option value="critical">🔴 Kritis (0x)</option>
              <option value="warning">{radarMode === 'monthly' ? '🟡 Kurang (1x)' : '🟡 Kurang (<50%)'}</option>
              <option value="safe">{radarMode === 'monthly' ? '🟢 Aman (≥2x)' : '🟢 Aman (≥50%)'}</option>
            </select>

            {/* Sort Toggle */}
            <button
              onClick={() => {
                sound.playPop();
                setSortBy((prev) => 
                  prev === 'attention' ? 'highest' : prev === 'highest' ? 'name' : 'attention'
                );
              }}
              className="px-3 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 border-2 border-slate-200 text-xs font-black flex items-center gap-1 transition-colors shrink-0"
              title="Ganti Pengurutan"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {sortBy === 'attention' ? 'Prioritas Kritis' : sortBy === 'highest' ? 'Paling Rajin' : 'Nama A-Z'}
              </span>
            </button>
          </div>
        </div>

        {/* Action Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-slate-100">
          <span className="text-xs font-bold text-slate-500">
            Menampilkan <strong>{filteredList.length}</strong> dari {a20Mentors.length} pengurus
          </span>

          <div className="flex items-center gap-2">
            <TactileButton
              onClick={handlePrintPdf}
              variant="white"
              size="sm"
              className="py-1.5 px-3 text-xs"
            >
              <Printer className="w-3.5 h-3.5 text-slate-700" />
              <span>Cetak PDF Kedis</span>
            </TactileButton>

            <TactileButton
              onClick={radarMode === 'cumulative' ? handleExportCumulativeCsv : handleExportMonthlyCsv}
              variant={radarMode === 'cumulative' ? 'blue' : 'brand'}
              size="sm"
              className="py-1.5 px-3 text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV ({radarMode === 'monthly' ? 'Bulanan' : 'Kumulatif'})</span>
            </TactileButton>
          </div>
        </div>
      </div>

      {/* List of Mentors (Hidden in Print, replaced by Official Table) */}
      <div className="no-print space-y-2.5">
        {isSuperAdmin && (
          <div className="p-3.5 rounded-2xl bg-indigo-950 text-indigo-100 border-2 border-indigo-700 shadow-[0_4px_0_0_#312e81] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-xs font-bold">
              <span className="p-1.5 rounded-xl bg-amber-400/20 text-amber-300 border border-amber-400/40 shrink-0">
                <Zap className="w-4 h-4" />
              </span>
              <span>
                <strong className="text-amber-300">Mode Bantu Absen A20 (Akses Ketua):</strong> Klik langsung tombol tanggal sesi (misal: <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-black">+ Hadir 30</span>) pada kartu pengurus untuk mencentang / membatalkan kehadiran kapan saja.
              </span>
            </div>
            {assistToast && (
              <span className="px-3 py-1 rounded-xl bg-emerald-500 text-white text-xs font-black shrink-0 animate-fade-in">
                {assistToast}
              </span>
            )}
          </div>
        )}

        {filteredList.length === 0 ? (
          <div className="text-center py-10 bg-white rounded-3xl border-2 border-dashed border-slate-300 p-6">
            <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-black text-slate-600">Tidak ada pengurus yang sesuai kriteria filter.</p>
          </div>
        ) : (
          filteredList.map((item) => {
            const { mentor, count, target, status, isOverachiever, attendedMeetings, percent } = item;

            return (
              <div
                key={mentor.id}
                className={`p-4 rounded-2xl border-2 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  status === 'critical'
                    ? 'bg-rose-50/50 border-rose-200 shadow-[0_3px_0_0_#fca5a5]'
                    : status === 'warning'
                    ? 'bg-yellow-50/50 border-yellow-200 shadow-[0_3px_0_0_#fef08a]'
                    : isOverachiever
                    ? 'bg-amber-50/40 border-amber-300 shadow-[0_3px_0_0_#fde047]'
                    : 'bg-white border-slate-200 shadow-[0_3px_0_0_#e2e8f0]'
                }`}
              >
                {/* Mentor Info */}
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-black text-sm text-slate-900">{mentor.name}</h4>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-black">
                      {mentor.class_name}
                    </span>
                    {isOverachiever && (
                      <span className="flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black">
                        <Star className="w-3 h-3 fill-amber-500 text-amber-600" />
                        <span>Super Dedikasi</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-bold text-slate-500">
                    {mentor.position}
                  </p>

                  {/* Attended meeting dates pills / info */}
                  {radarMode === 'monthly' ? (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10px] font-bold text-slate-400">
                        {isSuperAdmin ? 'Klik Tanggal (Bantu Absen):' : 'Kehadiran:'}
                      </span>
                      {monthMeetings.length === 0 ? (
                        <span className="text-[10px] text-slate-400 italic">Belum ada sesi di bulan ini</span>
                      ) : (
                        monthMeetings.map((m) => {
                          if (m.is_holiday) {
                            return (
                              <span
                                key={m.id}
                                title={`Sesi Libur Resmi: ${m.title} (${m.meeting_date})${m.holiday_reason ? ` — ${m.holiday_reason}` : ''} • Otomatis dispensasi kuota shift`}
                                className="px-2 py-0.5 rounded-lg text-[10px] font-black flex items-center gap-1 bg-amber-100/90 text-amber-950 border border-amber-300 shadow-[0_1px_0_0_#fde68a]"
                              >
                                🏖️ Tgl {m.meeting_date.slice(8)} (Libur{m.holiday_reason ? `: ${m.holiday_reason}` : ''})
                                <span className="text-[9px] px-1 py-0.2 rounded bg-amber-200 text-amber-900 font-extrabold">Dispen</span>
                              </span>
                            );
                          }

                          const hasAttended = attendedMeetings.some((am) => am.id === m.id);
                          const attRecord = getMentorAttendanceRecord(m.id, mentor.id);
                          const isHalfPermit = hasAttended && resolveAttendanceType(attRecord) === 'half_permit';
                          if (isSuperAdmin) {
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => handleToggleMentorAttendance(mentor, m)}
                                title={
                                  hasAttended
                                    ? `Klik untuk batalkan hadir ${mentor.name} di ${m.title} (${m.meeting_date})`
                                    : `Klik untuk bantu hadirkan ${mentor.name} di ${m.title} (${m.meeting_date})`
                                }
                                className={`px-2 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-transform active:translate-y-[1px] cursor-pointer ${
                                  hasAttended
                                    ? isHalfPermit
                                      ? 'bg-sky-500 text-white border-2 border-sky-700 shadow-[0_2px_0_0_#0369a1] hover:bg-sky-600'
                                      : 'bg-emerald-500 text-white border-2 border-emerald-700 shadow-[0_2px_0_0_#047857] hover:bg-emerald-600'
                                    : 'bg-white text-slate-700 border-2 border-slate-300 shadow-[0_2px_0_0_#cbd5e1] hover:border-indigo-500 hover:text-indigo-700 hover:bg-indigo-50'
                                }`}
                              >
                                {hasAttended
                                  ? `${isHalfPermit ? 'H½ Setengah' : '✓ Hadir'} Tgl ${m.meeting_date.slice(8)}`
                                  : `+ Hadir Tgl ${m.meeting_date.slice(8)}`}
                              </button>
                            );
                          }
                          return (
                            <span
                              key={m.id}
                              title={`${m.title || 'Pertemuan'} (${m.meeting_date})${isHalfPermit ? ' • Izin Setengah Sesi' : ''}`}
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-black flex items-center gap-1 ${
                                hasAttended
                                  ? isHalfPermit
                                    ? 'bg-sky-100 text-sky-800 border border-sky-300'
                                    : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-slate-100 text-slate-400 border border-slate-200'
                              }`}
                            >
                              {hasAttended ? (isHalfPermit ? 'H½' : '✓') : '✗'} {m.meeting_date.slice(8)}
                            </span>
                          );
                        })
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 pt-1 text-xs font-bold text-slate-500">
                      <span>Total: <strong>{count}</strong> dari {allHeldMeetings.length} Sesi Terlaksana</span>
                      <span>•</span>
                      <span className={percent >= 50 ? 'text-emerald-700 font-black' : 'text-rose-600 font-black'}>
                        {percent}% Kehadiran
                      </span>
                    </div>
                  )}
                </div>

                {/* Status Badge & Attendance Count */}
                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                  <div className="flex flex-col sm:items-end gap-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-500">Total:</span>
                      <span className={`text-base font-black px-2 py-0.5 rounded-xl border ${
                        count >= target 
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                          : count > 0
                          ? 'bg-yellow-50 text-yellow-900 border-yellow-300'
                          : 'bg-rose-50 text-rose-900 border-rose-300'
                      }`}>
                        {count} / {target} Sesi
                      </span>
                    </div>
                    {radarMode === 'monthly' && holidayMeetings.length > 0 && (
                      <span className="text-[10px] font-black text-amber-700">
                        {item.physicalCount} Hadir + {holidayMeetings.length} Dispen Libur
                      </span>
                    )}
                  </div>

                  <span className={`text-[11px] font-black px-2.5 py-1 rounded-xl border flex items-center gap-1 ${
                    status === 'safe'
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : status === 'warning'
                      ? 'bg-yellow-400 text-slate-950 border-yellow-500'
                      : 'bg-rose-600 text-white border-rose-700'
                  }`}>
                    {status === 'safe' && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {status === 'warning' && <AlertTriangle className="w-3.5 h-3.5" />}
                    {status === 'critical' && <ShieldAlert className="w-3.5 h-3.5" />}
                    <span>{item.statusLabel}</span>
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ========================================================= */}
      {/* OFFICIAL PRINTABLE RECAP TABLE FOR KEDIS (A4 LANDSCAPE) */}
      {/* HARAM ADA TANDA TANGAN (NO SIGNATURES AT ALL) */}
      {/* ========================================================= */}
      <div id="printable-discipline-radar" className="hidden print:block space-y-4 bg-white p-6">
        {/* Official Clean Heading with EC Logo */}
        <div className="border-b-2 border-slate-900 pb-3 mb-4 flex items-center justify-between gap-4 text-left">
          <div className="flex items-center gap-3.5">
            <img src="/logo.png" alt="EC SMEGA Logo" className="w-14 h-14 object-contain shrink-0" />
            <div>
              <h2 className="text-lg font-black text-slate-950 uppercase tracking-tight leading-tight">
                {radarMode === 'monthly'
                  ? 'REKAPITULASI KEDISIPLINAN BULANAN PENGURUS (ANGKATAN 20)'
                  : 'REKAPITULASI KEDISIPLINAN KUMULATIF / TAHUNAN PENGURUS (ANGKATAN 20)'}
              </h2>
              <p className="text-xs font-black text-slate-700 mt-0.5">
                EKSTRAKURIKULER ENGLISH CLUB — SMK NEGERI 1 PURBALINGGA
              </p>
              <p className="text-[11px] font-bold text-slate-500 mt-0.5">
                {radarMode === 'monthly'
                  ? `Periode: ${formatMonthTitle(selectedMonth)} • Standar Shift: Minimal 2x Hadir per Bulan • ${effectiveMeetings.length} Pertemuan Aktif`
                  : `Periode: Akumulasi Seluruh Pertemuan Semester / Tahun Ajaran • ${allHeldMeetings.length} Pertemuan Terlaksana • Target Shift: 50%`}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="inline-block px-3 py-1 rounded-xl bg-slate-100 text-slate-800 text-[10px] font-black border border-slate-300 uppercase tracking-wider">
              Laporan Sie Kedisiplinan
            </span>
          </div>
        </div>

        {/* Compact KPI Summary Bar */}
        <div className="grid grid-cols-4 gap-2.5 p-2.5 rounded-xl border border-slate-300 bg-slate-50 text-[11px] font-bold text-slate-800">
          <div>Total Pengurus: <strong>{stats.total} Orang</strong></div>
          <div>Aman / Disiplin: <strong className="text-emerald-700">{stats.safeCount} Orang ({stats.complianceRate}%)</strong></div>
          <div>{radarMode === 'monthly' ? 'Kurang 1 Sesi (1x):' : 'Di Bawah Kuota (<50%):'} <strong className="text-amber-700">{stats.warningCount} Orang</strong></div>
          <div>Kritis (0x): <strong className="text-rose-700">{stats.criticalCount} Orang</strong></div>
        </div>

        {/* Table View */}
        {radarMode === 'monthly' ? (
          /* MONTHLY TABLE */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse border border-slate-300">
              <thead className="bg-slate-100 text-slate-900 font-black">
                <tr>
                  <th className="border border-slate-300 py-2 px-2 w-8 text-center">No</th>
                  <th className="border border-slate-300 py-2 px-3 min-w-[170px]">Nama Lengkap</th>
                  <th className="border border-slate-300 py-2 px-2 w-20 text-center">Kelas</th>
                  <th className="border border-slate-300 py-2 px-3 min-w-[140px]">Jabatan / Sie</th>
                  <th className="border border-slate-300 py-2 px-2 min-w-[150px] text-center">Kehadiran Sesi Rabu</th>
                  <th className="border border-slate-300 py-2 px-2 w-20 text-center">Total Hadir</th>
                  <th className="border border-slate-300 py-2 px-3 w-36 text-center">Status Kedisiplinan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-bold">
                {filteredList.map((item, idx) => (
                  <tr key={item.mentor.id}>
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono text-slate-500">{idx + 1}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-slate-900 font-extrabold">{item.mentor.name}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-center text-slate-600">{item.mentor.class_name}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-slate-700">{item.mentor.position}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-center text-[10px] font-mono">
                      {item.attendedMeetings.length === 0 ? (
                        <span className="text-slate-400 italic">Belum Ada</span>
                      ) : (
                        item.attendedMeetings.map((m) => m.meeting_date.slice(8)).join(', ')
                      )}
                      {holidayMeetings.length > 0 && (
                        <span className="text-amber-700 font-bold ml-1">
                          (+{holidayMeetings.map((m) => `${m.meeting_date.slice(8)}L`).join(', ')})
                        </span>
                      )}
                    </td>
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono font-black text-slate-900">
                      {item.count} Sesi
                    </td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-black ${
                        item.status === 'safe'
                          ? 'bg-emerald-100 text-emerald-800'
                          : item.status === 'warning'
                          ? 'bg-yellow-100 text-yellow-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}>
                        {item.statusLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* CUMULATIVE / TAHUNAN TABLE */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse border border-slate-300">
              <thead className="bg-slate-100 text-slate-900 font-black">
                <tr>
                  <th className="border border-slate-300 py-2 px-2 w-8 text-center">No</th>
                  <th className="border border-slate-300 py-2 px-3 min-w-[170px]">Nama Lengkap</th>
                  <th className="border border-slate-300 py-2 px-2 w-20 text-center">Kelas</th>
                  <th className="border border-slate-300 py-2 px-3 min-w-[140px]">Jabatan / Sie</th>
                  <th className="border border-slate-300 py-2 px-2 w-24 text-center">Total Sesi</th>
                  <th className="border border-slate-300 py-2 px-2 w-24 text-center">Total Hadir</th>
                  <th className="border border-slate-300 py-2 px-2 w-28 text-center">% Kehadiran</th>
                  <th className="border border-slate-300 py-2 px-3 w-40 text-center">Kategori Dedikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-bold">
                {filteredList.map((item, idx) => (
                  <tr key={item.mentor.id}>
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono text-slate-500">{idx + 1}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-slate-900 font-extrabold">{item.mentor.name}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-center text-slate-600">{item.mentor.class_name}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-slate-700">{item.mentor.position}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono text-slate-700">
                      {allHeldMeetings.length} Sesi
                    </td>
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono font-black text-slate-900">
                      {item.count} Sesi
                    </td>
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono font-black">
                      <span className={item.percent >= 50 ? 'text-emerald-700' : 'text-rose-600'}>
                        {item.percent}%
                      </span>
                    </td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-black ${
                        item.status === 'safe'
                          ? 'bg-emerald-100 text-emerald-800'
                          : item.status === 'warning'
                          ? 'bg-yellow-100 text-yellow-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}>
                        {item.statusLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Legend Footer (HARAM ADA TANDA TANGAN / NO SIGNATURES) */}
        <div className="mt-4 pt-3 border-t border-slate-300 flex items-center justify-between text-[10px] font-bold text-slate-500">
          <div>
            {radarMode === 'monthly'
              ? 'Ketentuan Shift: Setiap pengurus wajib hadir minimal 2 kali pertemuan per bulan aktif. Sesi libur resmi sekolah (L) otomatis diberikan dispensasi kuota shift agar hak pengurus tetap terlindungi.'
              : 'Ketentuan Akumulasi: Pengurus wajib memenuhi target kehadiran minimal 50% dari total sesi semester/tahunan yang terlaksana.'}
          </div>
          <div>Total Data: {filteredList.length} Pengurus Angkatan 20</div>
        </div>
      </div>
    </div>
  );
};
