import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { 
  Users, 
  Search, 
  CheckCircle2, 
  KeyRound, 
  Sparkles, 
  AlertCircle, 
  RefreshCw, 
  HeartHandshake,
  Clock,
  Zap,
  Calendar,
  X
} from 'lucide-react';
import { Member, Meeting, Attendance } from '../../types/database';
import { TactileButton } from '../TactileButton';
import { sound } from '../../lib/audio';
import { EcEmptyArt, EcMoodIcon } from '../EcVectors';
import { supabase } from '../../lib/supabase';
import { getScheduleStatus } from '../../lib/schedule';
import { safeStorage } from '../../lib/storage';
import confetti from 'canvas-confetti';

interface MentorAttendanceProps {
  members: Member[];
  activeMeeting: Meeting | null;
  meetings?: Meeting[];
  attendances: Attendance[];
  isManualBypass?: boolean;
  isSuperAdmin?: boolean;
  onAttendanceChanged: () => void;
}

export const MentorAttendance: React.FC<MentorAttendanceProps> = ({
  members,
  activeMeeting,
  meetings = [],
  attendances,
  isManualBypass = false,
  isSuperAdmin = false,
  onAttendanceChanged,
}) => {
  const [showEasterEggModal, setShowEasterEggModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMentor, setSelectedMentor] = useState<Member | null>(() => {
    const savedId = safeStorage.get('ec_saved_mentor_id');
    if (savedId && members.length > 0) {
      return members.find((m) => m.id === savedId) || null;
    }
    return null;
  });

  // Re-sync saved mentor once members are fetched
  useEffect(() => {
    if (!selectedMentor && members.length > 0) {
      const savedId = safeStorage.get('ec_saved_mentor_id');
      if (savedId) {
        const found = members.find((m) => m.id === savedId);
        if (found) setSelectedMentor(found);
      }
    }
  }, [members, selectedMentor]);
  const [tokenInput, setTokenInput] = useState('');
  const [mood, setMood] = useState<'super_fun' | 'okay' | 'boring'>('super_fun');
  const [issues, setIssues] = useState('');
  const [suggestions, setSuggestions] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successRecorded, setSuccessRecorded] = useState(false);
  const [recordedType, setRecordedType] = useState<'present' | 'half_permit'>('present');

  // Super Admin Quick-Assist state
  const [assistMeetingId, setAssistMeetingId] = useState<string>('');
  const [assistSearch, setAssistSearch] = useState<string>('');
  const [optimisticAssistMap, setOptimisticAssistMap] = useState<Record<string, boolean>>({});
  const [assistToast, setAssistToast] = useState<string | null>(null);

  // Filter Angkatan 20 mentors (59 members)
  const a20Mentors = useMemo(() => {
    return members.filter((m) => m.generation === 20 && m.status === 'active');
  }, [members]);

  // All meetings for Super Admin Assist selector
  const availableAssistMeetings = useMemo(() => {
    return [...meetings].sort((a, b) => b.meeting_date.localeCompare(a.meeting_date));
  }, [meetings]);

  const selectedAssistMeeting = useMemo(() => {
    if (assistMeetingId) {
      const found = availableAssistMeetings.find((m) => m.id === assistMeetingId);
      if (found) return found;
    }
    return activeMeeting || availableAssistMeetings[0] || null;
  }, [assistMeetingId, availableAssistMeetings, activeMeeting]);

  const isMentorPresentInMeeting = useCallback(
    (meetingId: string, memberId: string) => {
      const key = `${meetingId}_${memberId}`;
      if (key in optimisticAssistMap) {
        return optimisticAssistMap[key];
      }
      return attendances.some((a) => a.meeting_id === meetingId && a.member_id === memberId);
    },
    [attendances, optimisticAssistMap]
  );

  // Attendances for current meeting (strictly filtered to Angkatan 20 mentors)
  const attendedMentorSet = useMemo(() => {
    if (!activeMeeting) return new Set<string>();
    return new Set(
      a20Mentors
        .filter((m) => isMentorPresentInMeeting(activeMeeting.id, m.id))
        .map((m) => m.id)
    );
  }, [activeMeeting, a20Mentors, isMentorPresentInMeeting]);

  // Filtered mentors for Super Admin Quick-Assist list
  const filteredAssistMentors = useMemo(() => {
    const q = assistSearch.trim().toLowerCase();
    return a20Mentors
      .filter(
        (m) =>
          !q ||
          m.name.toLowerCase().includes(q) ||
          m.position.toLowerCase().includes(q) ||
          m.class_name.toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [a20Mentors, assistSearch]);

  // Super Admin 1-Click Assist Handler
  const handleSuperAdminToggle = async (mentor: Member, targetMeeting: Meeting) => {
    if (!isSuperAdmin) return;
    const key = `${targetMeeting.id}_${mentor.id}`;
    const currentlyAttended = isMentorPresentInMeeting(targetMeeting.id, mentor.id);
    const nextState = !currentlyAttended;

    // 0ms Optimistic Update
    setOptimisticAssistMap((prev) => ({ ...prev, [key]: nextState }));
    if (nextState) {
      sound.playSuccess();
      setAssistToast(`✓ ${mentor.name} berhasil dibantu HADIR di sesi ${targetMeeting.title}`);
    } else {
      sound.playPop();
      setAssistToast(`✗ Kehadiran ${mentor.name} di sesi ${targetMeeting.title} dibatalkan`);
    }
    setTimeout(() => setAssistToast(null), 3500);

    try {
      // 1. Coba lewat RPC admin_toggle_attendance (Atomic & Security Definer)
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('admin_toggle_attendance', {
        p_meeting_id: targetMeeting.id,
        p_member_id: mentor.id,
        p_state: nextState,
      });

      if (rpcErr || (rpcRes && !rpcRes.success)) {
        // Fallback jika database belum update RPC: eksekusi direct table
        const { error: delErr } = await supabase
          .from('attendances')
          .delete()
          .eq('meeting_id', targetMeeting.id)
          .eq('member_id', mentor.id);

        if (delErr) throw delErr;

        if (nextState) {
          const { error: insErr } = await supabase.from('attendances').insert({
            meeting_id: targetMeeting.id,
            member_id: mentor.id,
            feedback_rating: 'super_fun',
            critique: null,
            next_agenda_suggestion: null,
            is_anonymous: false,
          });
          if (insErr) throw insErr;
        }
      }

      onAttendanceChanged();
    } catch (err: any) {
      console.error('Error in Super Admin A20 assist:', err);
      sound.playError();
      setOptimisticAssistMap((prev) => ({ ...prev, [key]: currentlyAttended }));
      setAssistToast(`Gagal menyimpan: ${err.message || 'Database error'}`);
    }
  };

  // Live ticker to re-evaluate scheduleStatus every 10 seconds (e.g. at 15:40 and 18:00 WIB arrival)
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setClockTick((t) => t + 1);
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  // Schedule status specifically for mentors (active until 18:00 WIB, or bypassed for Super Admin)
  const scheduleStatus = useMemo(() => {
    return getScheduleStatus(activeMeeting, Boolean(isManualBypass || isSuperAdmin), 'mentor');
  }, [activeMeeting, isManualBypass, isSuperAdmin, clockTick]);

  // Autocomplete matching
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return a20Mentors
      .filter((m) => m.name.toLowerCase().includes(q) || m.position.toLowerCase().includes(q))
      .slice(0, 6);
  }, [searchQuery, a20Mentors]);

  // Check if selected mentor already attended
  const isSelectedAlreadyAttended = useMemo(() => {
    if (!selectedMentor) return false;
    return attendedMentorSet.has(selectedMentor.id);
  }, [selectedMentor, attendedMentorSet]);

  const handleSelectMentor = (m: Member) => {
    sound.playPop();
    setSelectedMentor(m);
    safeStorage.set('ec_saved_mentor_id', m.id);
    setSearchQuery('');
    setErrorMessage(null);
    setSuccessRecorded(false);
  };

  const handleResetMentor = () => {
    sound.playPop();
    setSelectedMentor(null);
    safeStorage.remove('ec_saved_mentor_id');
    setSearchQuery('');
    setSuccessRecorded(false);
  };

  // Submit self-attendance
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!scheduleStatus.isActive && !isSuperAdmin) {
      sound.playError();
      setErrorMessage(scheduleStatus.statusText);
      return;
    }

    if (!activeMeeting) {
      sound.playError();
      setErrorMessage('Belum ada pertemuan eskul aktif saat ini!');
      return;
    }

    if (!selectedMentor) {
      sound.playError();
      setErrorMessage('Silakan cari dan pilih namamu terlebih dahulu!');
      return;
    }

    const cleanInput = tokenInput.trim().toUpperCase();
    if (!isSuperAdmin && activeMeeting.token && cleanInput === activeMeeting.token.trim().toUpperCase()) {
      sound.playError();
      setErrorMessage('Ini token hadir penuh adik kelas! Masukkan Token Pengurus A20 atau Token Izin Setengah yaa.');
      return;
    }

    setIsLoading(true);

    try {
      // Atomic Server-Side RPC: Validasi jam WIB (half_token >= 15:40, mentor_token >= 16:10, tutup 18:00), duplikasi & simpan
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('submit_mentor_attendance', {
        p_meeting_id: activeMeeting.id,
        p_member_id: selectedMentor.id,
        p_token_input: cleanInput,
        p_feedback_rating: mood,
        p_critique: issues.trim() || null,
        p_next_agenda: suggestions.trim() || null,
        p_is_anonymous: isAnonymous,
      });

      if (rpcErr) throw rpcErr;

      if (rpcRes && !rpcRes.success) {
        sound.playError();
        if (rpcRes.code === 'BEFORE_1610') {
          setShowEasterEggModal(true);
        } else {
          setErrorMessage(rpcRes.message || 'Gagal mencatat presensi.');
        }
        return;
      }

      sound.playSuccess();
      setRecordedType(rpcRes?.attendance_type === 'half_permit' ? 'half_permit' : 'present');
      setSuccessRecorded(true);
      safeStorage.set('ec_saved_mentor_id', selectedMentor.id);
      setTokenInput('');
      setIssues('');
      setSuggestions('');
      
      confetti({
        particleCount: 75,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#2563eb', '#dc2626', '#eab308', '#22c55e'],
      });

      onAttendanceChanged();
    } catch (err: any) {
      console.error('Error submitting mentor attendance:', err);
      sound.playError();
      setErrorMessage('Gagal mencatat presensi: ' + err.message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner (Bright Duolingo 2.0 + EC Logo Palette) */}
      <div className="p-5 sm:p-6 rounded-2xl bg-white border-2 border-sky-200 shadow-[0_3px_0_0_#bae6fd] space-y-3">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-2xl bg-sky-50 text-sky-600 border-2 border-sky-200 shrink-0">
            <HeartHandshake className="w-5 h-5" />
          </span>
          <div>
            <span className="text-[11px] font-bold text-sky-700 block">
              Presensi Mandiri Pengurus
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#262626]">
              Presensi & Curhat Sesi — Angkatan 20
            </h2>
          </div>
        </div>

        <p className="text-xs font-semibold text-slate-600 leading-relaxed max-w-xl">
          Khusus pengurus Angkatan 20. Masukkan <strong className="text-[#262626]">Token Pengurus</strong> atau <strong className="text-[#262626]">Token Izin Setengah</strong>, lalu bagikan evaluasi eskul hari ini secara jujur.
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs font-bold text-slate-600">
          <span>Sesi: <strong className="text-[#262626]">{activeMeeting ? activeMeeting.title : 'Pertemuan Aktif'}</strong></span>
          <span>•</span>
          <span>Hadir: <strong className="text-blue-700">{attendedMentorSet.size} / {a20Mentors.length}</strong></span>
          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
            scheduleStatus.badgeColor === 'emerald' ? 'bg-green-50 text-green-700 border-green-200' :
            scheduleStatus.badgeColor === 'amber' ? 'bg-yellow-50 text-yellow-800 border-yellow-300' :
            scheduleStatus.badgeColor === 'rose' ? 'bg-red-50 text-red-700 border-red-200' :
            'bg-slate-100 text-slate-600 border-slate-200'
          }`}>
            {scheduleStatus.statusText}
          </span>
        </div>

        {/* 18:00 WIB Extension Info Card */}
        <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200 text-xs text-slate-700 font-semibold flex items-center gap-2.5">
          <Clock className="w-4 h-4 text-sky-600 shrink-0" />
          <span>
            <strong className="text-[#262626]">Jadwal Pengurus:</strong> Izin setengah (<code>half_token</code>) dibuka <strong>15:40 WIB</strong> • Hadir penuh <strong>16:10 WIB</strong> • Tutup <strong>18:00 WIB</strong>.
          </span>
        </div>
      </div>

      {/* Main Attendance Card */}
      {scheduleStatus.isHoliday ? (
        <div className="bg-white rounded-3xl border-2 border-yellow-300 shadow-[0_6px_0_0_#fde047] p-8 text-center space-y-4">
          <div className="mx-auto flex items-center justify-center">
            <EcEmptyArt kind="holiday" className="w-16 h-16" />
          </div>
          <div>
            <span className="inline-block px-3 py-1 rounded-full bg-yellow-100 text-yellow-800 text-xs font-black uppercase tracking-wider mb-2">
              Pertemuan Pengurus Hari Ini Libur
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900">
              {activeMeeting?.holiday_reason || 'Kegiatan English Club Ditiadakan'}
            </h2>
            <p className="text-xs sm:text-sm font-bold text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">
              Presensi dan evaluasi ditiadakan untuk seluruh 59 pengurus Angkatan 20 (0 Alpa). Selamat beristirahat dan sampai jumpa di hari Rabu minggu depan!
            </p>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-[0_6px_0_0_#e2e8f0] p-6 space-y-5">
          {/* Step 1: Member Selector */}
        <div>
          <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-2">
            1. Cari & Pilih Namamu (Pengurus A20)
          </label>

          {selectedMentor ? (
            <div className="flex items-center justify-between p-3.5 bg-blue-50 border-2 border-blue-300 rounded-2xl shadow-sm">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-sm text-slate-900">{selectedMentor.name}</h3>
                  <span className="px-2 py-0.2 rounded-md bg-blue-200 text-blue-950 text-[10px] font-black">
                    {selectedMentor.class_name}
                  </span>
                </div>
                <p className="text-xs font-bold text-blue-700">{selectedMentor.position}</p>
              </div>

              <button
                type="button"
                onClick={handleResetMentor}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-black transition-colors"
              >
                Ganti
              </button>
            </div>
          ) : (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ketik minimal 2 huruf namamu (misal: Chandra, Kevin, Prisa)..."
                className="w-full pl-10 pr-4 py-3 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none transition-colors"
              />

              {searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border-2 border-slate-200 rounded-2xl shadow-xl overflow-hidden z-20">
                  {searchResults.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSelectMentor(m)}
                      className="w-full px-4 py-2.5 text-left flex items-center justify-between hover:bg-blue-50/70 border-b border-slate-100 last:border-b-0 transition-colors"
                    >
                      <div>
                        <span className="text-xs font-black text-slate-900">{m.name}</span>
                        <p className="text-[11px] text-slate-500 font-bold">{m.position}</p>
                      </div>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {m.class_name}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* If already attended message */}
        {isSelectedAlreadyAttended && (
          <div className="p-4 rounded-2xl bg-green-50 border-2 border-green-300 text-green-950 flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
            <div className="text-xs">
              <strong className="block font-black text-green-900">Kamu Sudah Tercatat Hadir!</strong>
              <span className="font-bold text-green-800">
                Terima kasih sudah bertugas di eskul hari ini. Presensimu sudah aman di kuota bulanan.
              </span>
            </div>
          </div>
        )}

        {/* If successfully just submitted */}
        {successRecorded && (
          <div className={`p-4 rounded-2xl text-white flex items-center gap-3 animate-fade-in ${
            recordedType === 'half_permit'
              ? 'bg-sky-500 shadow-[0_4px_0_0_#0369a1]'
              : 'bg-green-500 shadow-[0_4px_0_0_#15803d]'
          }`}>
            <CheckCircle2 className="w-6 h-6 text-white shrink-0" />
            <div>
              <strong className="block font-black text-sm">
                {recordedType === 'half_permit'
                  ? 'Presensi Setengah Sesi (H½) Berhasil!'
                  : 'Presensi & Curhat Berhasil Dikirim!'}
              </strong>
              <p className="text-xs text-white/90 font-bold">
                {recordedType === 'half_permit'
                  ? 'Status izin setengah sesimu tercatat sah di rekap A20. Terima kasih sudah konfirmasi!'
                  : 'Unek-unek dan evaluasimu sudah tersimpan di brankas ketua. Terima kasih dedikasinya!'}
              </p>
            </div>
          </div>
        )}

        {/* Form only shown if mentor selected and hasn't attended yet */}
        {selectedMentor && !isSelectedAlreadyAttended && !successRecorded && (
          <form onSubmit={handleSubmit} className="space-y-4 pt-2 border-t border-slate-100">
            {/* Step 2: Token Pengurus / Izin Setengah */}
            <div>
              <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5">
                2. Token Pengurus / Izin Setengah
              </label>
              {isSuperAdmin ? (
                <div className="p-3 rounded-2xl bg-blue-50 border-2 border-blue-300 text-blue-950 text-xs font-bold flex items-center gap-2">
                  <Zap className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>
                    <strong>Akses Super Admin (Ketua) Aktif:</strong> Bebas batas jam 18:00 WIB &amp; otomatis melewati Token Pengurus.
                  </span>
                </div>
              ) : (
                <>
                  <div className="relative flex items-center">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="Token rahasia pengurus..."
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-sm font-black tracking-widest text-slate-900 uppercase focus:bg-white focus:border-blue-500 focus:outline-none transition-colors"
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 font-bold mt-1">
                    * Hadir penuh pakai <strong>Token Pengurus A20</strong> (mulai 16:10 WIB). Izin setengah pakai <strong>Token Setengah Sesi</strong> (sama seperti A21, mulai 15:40 WIB).
                  </p>
                </>
              )}
            </div>

            {/* Step 3: Curhat & Evaluasi */}
            <div className="space-y-3 p-4 bg-slate-50 rounded-2xl border-2 border-slate-200">
              <div>
                <label className="block text-xs font-black text-slate-800 mb-1.5 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-yellow-500" />
                  <span>3. Gimana Kondisi &amp; Kelancaran Eskul Hari Ini?</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      setMood('super_fun');
                    }}
                    className={`p-2.5 rounded-xl border-2 text-xs font-black flex flex-col items-center gap-1 transition-[transform,box-shadow,background-color,border-color,color] ${
                      mood === 'super_fun'
                        ? 'bg-yellow-100 border-yellow-400 text-yellow-950 shadow-[0_2px_0_0_#eab308]'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <EcMoodIcon mood="super_fun" className="w-7 h-7" />
                    <span>Lancar Banget</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      setMood('okay');
                    }}
                    className={`p-2.5 rounded-xl border-2 text-xs font-black flex flex-col items-center gap-1 transition-[transform,box-shadow,background-color,border-color,color] ${
                      mood === 'okay'
                        ? 'bg-blue-100 border-blue-400 text-blue-950 shadow-[0_2px_0_0_#3b82f6]'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <EcMoodIcon mood="okay" className="w-7 h-7" />
                    <span>Cukup Baik</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      setMood('boring');
                    }}
                    className={`p-2.5 rounded-xl border-2 text-xs font-black flex flex-col items-center gap-1 transition-[transform,box-shadow,background-color,border-color,color] ${
                      mood === 'boring'
                        ? 'bg-red-100 border-red-400 text-red-950 shadow-[0_2px_0_0_#ef4444]'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <EcMoodIcon mood="boring" className="w-7 h-7" />
                    <span>Banyak Kendala</span>
                  </button>
                </div>
              </div>

              {/* Unek-unek kendala */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  Unek-unek atau Masalah Riil yang Terjadi Tadi:
                </label>
                <textarea
                  value={issues}
                  onChange={(e) => setIssues(e.target.value)}
                  rows={2}
                  placeholder="Jujur aja, apa yang bikin ribet tadi? (Adik kelas susah diatur, mic mati, rundown molor, anggota sie kurang orang)..."
                  className="w-full p-2.5 bg-white border-2 border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Saran minggu depan */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  Saran / Solusi untuk Pertemuan Minggu Depan:
                </label>
                <input
                  type="text"
                  value={suggestions}
                  onChange={(e) => setSuggestions(e.target.value)}
                  placeholder="Misal: minggu depan bawa speaker cadangan, games diubah..."
                  className="w-full p-2.5 bg-white border-2 border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Anonymous Checkbox */}
              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                />
                <span className="text-xs font-bold text-slate-600 select-none">
                  Kirim unek-unek secara anonim (Nama dirahasiakan dari kotak curhat)
                </span>
              </label>
            </div>

            {/* Error banner */}
            {errorMessage && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Submit button */}
            <TactileButton
              type="submit"
              disabled={isLoading || (!isSuperAdmin && (!tokenInput.trim() || !scheduleStatus.isActive))}
              variant={scheduleStatus.isActive || isSuperAdmin ? 'brand' : 'slate'}
              size="lg"
              className="w-full py-3 text-sm"
            >
              {isLoading ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {!scheduleStatus.isActive && !isSuperAdmin ? scheduleStatus.statusText : 'KIRIM PRESENSI & EVALUASI'}
              </span>
            </TactileButton>
          </form>
        )}
      </div>
      )}

      {/* Super Admin Quick-Assist Panel for Angkatan 20 */}
      {isSuperAdmin && selectedAssistMeeting && (
        <div className="bg-white rounded-3xl border-2 border-blue-300 shadow-[0_6px_0_0_#bfdbfe] p-5 space-y-4">
          {selectedAssistMeeting.is_holiday && (
            <div className="p-3.5 rounded-2xl bg-yellow-50 border-2 border-yellow-300 text-yellow-950 text-xs font-bold flex items-center gap-2">
              
              <span>
                <strong>Sesi {selectedAssistMeeting.title} Resmi Diliburkan ({selectedAssistMeeting.holiday_reason || 'PJJ / Libur Sekolah'}).</strong> Seluruh pengurus tidak dihitung alpa di radar kedisiplinan.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-2xl bg-blue-100 text-blue-700 border border-blue-300 shrink-0">
                <Zap className="w-5 h-5" />
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-700 text-yellow-300">
                    Khusus Ketua / Super Admin
                  </span>
                </div>
                <h3 className="text-sm sm:text-base font-black text-slate-900 mt-0.5">
                  Bantu Absen Cepat Pengurus Angkatan 20 (Bebas Jam &amp; Sesi)
                </h3>
              </div>
            </div>

            {assistToast && (
              <span className="px-3 py-1.5 rounded-xl bg-green-500 text-white text-xs font-black shrink-0 animate-fade-in">
                {assistToast}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Session Selector */}
            <div>
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                <span>Pilih Sesi Pertemuan:</span>
              </label>
              <select
                value={selectedAssistMeeting.id}
                onChange={(e) => {
                  sound.playPop();
                  setAssistMeetingId(e.target.value);
                }}
                className="w-full px-3 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-xs font-black text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                {availableAssistMeetings.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.meeting_date} — {m.title} {m.is_active ? '(Sesi Aktif)' : '(Arsip)'}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Search Mentor */}
            <div>
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                <Search className="w-3.5 h-3.5 text-blue-600" />
                <span>Cari Nama Pengurus A20:</span>
              </label>
              <input
                type="text"
                value={assistSearch}
                onChange={(e) => setAssistSearch(e.target.value)}
                placeholder="Ketik nama pengurus (misal: Chandra, Kevin, Prisa)..."
                className="w-full px-3 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Grid of Mentors with 1-Click Assist Button */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-80 overflow-y-auto pr-1 pt-1">
            {filteredAssistMentors.map((mentor) => {
              const isPresent = isMentorPresentInMeeting(selectedAssistMeeting.id, mentor.id);
              return (
                <div
                  key={mentor.id}
                  className={`p-2.5 rounded-2xl border-2 flex items-center justify-between gap-2 transition-colors ${
                    isPresent
                      ? 'bg-green-50/80 border-green-300'
                      : 'bg-slate-50 border-slate-200 hover:border-blue-300'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="text-xs font-black text-slate-900 block truncate">
                      {mentor.name}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 block truncate">
                      {mentor.position} • {mentor.class_name}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSuperAdminToggle(mentor, selectedAssistMeeting)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black shrink-0 border-2 transition-transform active:translate-y-[1px] cursor-pointer ${
                      isPresent
                        ? 'bg-green-500 text-white border-green-700 shadow-[0_2px_0_0_#15803d] hover:bg-red-500 hover:border-red-700'
                        : 'bg-blue-600 text-white border-blue-800 shadow-[0_2px_0_0_#1e3a8a] hover:bg-blue-700'
                    }`}
                    title={isPresent ? 'Klik untuk batalkan hadir' : 'Klik untuk bantu hadirkan'}
                  >
                    {isPresent ? '✓ Hadir' : '+ Hadirkan'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* List of mentors who attended today */}
      <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Pengurus yang Sudah Hadir Hari Ini</span>
          </h3>
          <span className="text-xs font-black px-2.5 py-0.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200">
            {attendedMentorSet.size} Orang
          </span>
        </div>

        {attendedMentorSet.size === 0 ? (
          <p className="text-xs font-bold text-slate-400 py-4 text-center">
            Belum ada pengurus yang mengisi presensi hari ini.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {a20Mentors
              .filter((m) => attendedMentorSet.has(m.id))
              .map((mentor) => (
                <div
                  key={mentor.id}
                  className="p-2.5 rounded-xl bg-green-50/70 border border-green-200 flex items-center justify-between"
                >
                  <div className="truncate">
                    <span className="text-xs font-black text-slate-900 block truncate">
                      {mentor.name}
                    </span>
                    <span className="text-[10px] font-bold text-green-800 truncate">
                      {mentor.position}
                    </span>
                  </div>
                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-green-200 text-green-900 shrink-0 ml-1">
                    ✓ Hadir
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* ================= EASTER EGG POPUP (< 16:10 WIB) ================= */}
      {showEasterEggModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-fade-in">
          <div className="relative w-full max-w-md bg-white rounded-3xl border-2 border-blue-400 shadow-[0_8px_0_0_#1e3a8a] p-6 space-y-4">
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setShowEasterEggModal(false);
              }}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="text-center space-y-3 pt-2">
              <div className="w-16 h-16 mx-auto rounded-3xl bg-blue-100 text-blue-700 border-2 border-blue-300 flex items-center justify-center shadow-md">
                <Clock className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-black text-slate-900 leading-tight">
                Oops! Terlalu Cepat...
              </h3>
              <div className="p-4 rounded-2xl bg-blue-50/90 border-2 border-blue-200 text-slate-800 text-xs sm:text-sm font-bold leading-relaxed text-left space-y-2">
                <p>
                  HIII, kamuu dapet tokenn darimanaa??, mungkinn ngejeboll? atauu emangg kebetulann nebakk, hmm mohonn bantuanya agar lebih menghargaiiii teman-temann yangg lainnya yaaa, karenaa mereka harus menunggu sampaii agenda selesaii lhoo agar bisaa dapat tokenn :)
                </p>
              </div>
              <p className="text-[11px] font-bold text-slate-500">
                Presensi pengurus baru dibuka setelah rangkaian agenda utama eskul selesai (mulai pukul 16:10 WIB ke atas).
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setShowEasterEggModal(false);
              }}
              className="w-full py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black border-2 border-blue-800 shadow-[0_4px_0_0_#1e3a8a] active:translate-y-1 active:shadow-none transition-[transform,box-shadow,background-color,border-color,color] cursor-pointer"
            >
              Oke, Aku Paham
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
