import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Sparkles, 
  Check, 
  RefreshCw, 
  Dices, 
  Clock, 
  Zap,
  AlertCircle,
  X,
  Trash2,
  Calendar,
  Plus
} from 'lucide-react';
import { Meeting } from '../../types/database';
import { TactileButton } from '../TactileButton';
import { sound } from '../../lib/audio';
import { supabase } from '../../lib/supabase';
import { getScheduleStatus, getTargetWednesdayDate } from '../../lib/schedule';
import { getRandomIdiom } from '../../data/idioms';

const formatMeetingDateIndo = (dateStr?: string) => {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr + 'T00:00:00');
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
  } catch {
    return dateStr;
  }
};

interface MeetingControlProps {
  activeMeeting: Meeting | null;
  meetings?: Meeting[];
  mentorToken: string;
  onMentorTokenUpdated: (newTok: string) => void;
  isManualBypass: boolean;
  onToggleManualBypass: (state: boolean) => void;
  onMeetingUpdated: () => void;
  isRegistrationOpen: boolean;
  onToggleRegistration: (newState: boolean) => void;
  currentPin: string;
  onPinUpdated: (newPin: string) => void;
  onAttendanceChanged?: () => void;
}

export const MeetingControl: React.FC<MeetingControlProps> = ({
  activeMeeting,
  meetings = [],
  mentorToken,
  onMentorTokenUpdated,
  isManualBypass,
  onToggleManualBypass,
  onMeetingUpdated,
  isRegistrationOpen,
  onToggleRegistration,
  currentPin,
  onPinUpdated,
  onAttendanceChanged,
}) => {
  const targetWed = getTargetWednesdayDate();

  // Multi-session tracking: 'new' or specific meeting ID
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(
    activeMeeting?.id || (meetings.length > 0 ? meetings[0].id : 'new')
  );

  // New / Edit Meeting state
  const [meetingDate, setMeetingDate] = useState(activeMeeting?.meeting_date || targetWed.dateStr);
  const [title, setTitle] = useState(activeMeeting?.title || 'Weekly English Gathering');
  const [token, setToken] = useState(activeMeeting?.token || 'EAGLE21');
  const [halfToken, setHalfToken] = useState(activeMeeting?.half_token || 'HALF21');
  const [mentorTokenInput, setMentorTokenInput] = useState(mentorToken || '');
  const [word, setWord] = useState(activeMeeting?.word_of_the_day || 'Piece of cake (Sangat mudah)');
  const [meaning, setMeaning] = useState(activeMeeting?.word_meaning || 'Idiom yang digunakan saat sesuatu terasa sangat mudah diselesaikan.');
  const [isHoliday, setIsHoliday] = useState(Boolean(activeMeeting?.is_holiday));
  const [holidayReason, setHolidayReason] = useState(activeMeeting?.holiday_reason || '');
  const [isLoading, setIsLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showHolidayModal, setShowHolidayModal] = useState(false);

  // PIN settings state
  const [newPin, setNewPin] = useState('');
  const [pinSuccess, setPinSuccess] = useState(false);

  // Archive Safeguard & Confirmation States
  const [showActivateConfirmModal, setShowActivateConfirmModal] = useState(false);
  const isSelectedActive = Boolean(activeMeeting && selectedMeetingId === activeMeeting.id);
  const isNewSession = selectedMeetingId === 'new';
  const isArchiveSession = !isNewSession && !isSelectedActive;

  const sampleStudentTokens = ['EAGLE21', 'SPEAK21', 'SMART21', 'VOCA21', 'BRAVO21', 'SUPER21'];
  const sampleHalfTokens = ['HALF21', 'IZIN21', 'MID21', 'BREAK21', 'CUTI21', 'HALFEC'];
  const sampleMentorTokens = [
    'LEAD20',
    'MENTOR20',
    'COMMAND20',
    'SMEGA20',
    'SOLID20',
    'IMPACT20',
    'LEGACY20',
    'SPIRIT20',
    'PRIDE20',
    'CHAMP20',
  ];

  const manualNewRef = useRef(false);
  const lastSyncedSnapshotRef = useRef('');

  const populateFieldsFromMeeting = (target: Meeting) => {
    setMeetingDate(target.meeting_date || targetWed.dateStr);
    setTitle(target.title || 'Weekly English Gathering');
    setToken(target.token || 'EAGLE21');
    setHalfToken(target.half_token || 'HALF21');
    if (target.mentor_token) {
      setMentorTokenInput(target.mentor_token);
    }
    setWord(target.word_of_the_day || 'Piece of cake (Sangat mudah)');
    setMeaning(target.word_meaning || '');
    setIsHoliday(Boolean(target.is_holiday));
    setHolidayReason(target.holiday_reason || '');
  };

  const serializeMeetingSnapshot = (m: Meeting) =>
    `${m.id}|${m.meeting_date}|${m.title}|${m.token}|${m.half_token || ''}|${m.mentor_token || ''}|${m.word_of_the_day || ''}|${m.word_meaning || ''}|${Boolean(m.is_holiday)}|${m.holiday_reason || ''}`;

  const scheduleStatus = getScheduleStatus(activeMeeting, isManualBypass);

  useEffect(() => {
    if (mentorToken && selectedMeetingId !== 'new') {
      setMentorTokenInput(mentorToken);
    }
  }, [mentorToken, selectedMeetingId]);

  useEffect(() => {
    if (selectedMeetingId === 'new') {
      if (!manualNewRef.current && activeMeeting?.id) {
        setSelectedMeetingId(activeMeeting.id);
        lastSyncedSnapshotRef.current = serializeMeetingSnapshot(activeMeeting);
        populateFieldsFromMeeting(activeMeeting);
      }
      return;
    }

    const currentTarget =
      meetings.find((m) => m.id === selectedMeetingId) ||
      (activeMeeting?.id === selectedMeetingId ? activeMeeting : undefined);

    if (currentTarget) {
      const snapshot = serializeMeetingSnapshot(currentTarget);
      if (snapshot !== lastSyncedSnapshotRef.current) {
        lastSyncedSnapshotRef.current = snapshot;
        populateFieldsFromMeeting(currentTarget);
      }
    }
  }, [activeMeeting, meetings, selectedMeetingId]);

  const handleSelectMeeting = (id: string) => {
    sound.playPop();
    if (id === 'new') {
      handleStartNewSession();
      return;
    }
    const target = meetings.find((m) => m.id === id) || activeMeeting;
    if (!target) return;
    manualNewRef.current = false;
    setSelectedMeetingId(id);
    lastSyncedSnapshotRef.current = serializeMeetingSnapshot(target);
    populateFieldsFromMeeting(target);
  };

  const handleStartNewSession = () => {
    sound.playPop();
    manualNewRef.current = true;
    lastSyncedSnapshotRef.current = 'new';
    let nextDateStr = targetWed.dateStr;
    if (meetings && meetings.length > 0) {
      const dates = meetings.map((m) => m.meeting_date).filter(Boolean).sort();
      const latestDateStr = dates[dates.length - 1];
      if (latestDateStr) {
        const latest = new Date(latestDateStr + 'T00:00:00');
        latest.setDate(latest.getDate() + 7);
        const y = latest.getFullYear();
        const m = String(latest.getMonth() + 1).padStart(2, '0');
        const d = String(latest.getDate()).padStart(2, '0');
        nextDateStr = `${y}-${m}-${d}`;
      }
    }
    setSelectedMeetingId('new');
    setMeetingDate(nextDateStr);
    setTitle(`Weekly English Gathering #${meetings.length + 1}`);
    const randToken = sampleStudentTokens[Math.floor(Math.random() * sampleStudentTokens.length)];
    setToken(randToken);
    const randHalfTok = sampleHalfTokens[Math.floor(Math.random() * sampleHalfTokens.length)];
    setHalfToken(randHalfTok);
    const randMentorTok = sampleMentorTokens[Math.floor(Math.random() * sampleMentorTokens.length)];
    setMentorTokenInput(randMentorTok);
    const randIdiom = getRandomIdiom();
    setWord(randIdiom.word);
    setMeaning(randIdiom.meaning);
    setIsHoliday(false);
    setHolidayReason('');
    setSuccessMsg(`Mode: Menyiapkan Sesi Baru untuk ${formatMeetingDateIndo(nextDateStr)}. Klik Simpan untuk menerbitkan!`);
    setTimeout(() => setSuccessMsg(null), 4000);
  };

  const handleRandomStudentToken = () => {
    sound.playPop();
    const rand = sampleStudentTokens[Math.floor(Math.random() * sampleStudentTokens.length)];
    setToken(rand);
  };

  const handleRandomHalfToken = () => {
    sound.playPop();
    const rand = sampleHalfTokens[Math.floor(Math.random() * sampleHalfTokens.length)];
    setHalfToken(rand);
  };

  const handleRandomMentorToken = () => {
    sound.playPop();
    const rand = sampleMentorTokens[Math.floor(Math.random() * sampleMentorTokens.length)];
    setMentorTokenInput(rand);
  };

  const handleRandomIdiom = () => {
    sound.playPop();
    const item = getRandomIdiom();
    setWord(item.word);
    setMeaning(item.meaning);
  };

  const applyToggleHoliday = async (nextState: boolean) => {
    if (!activeMeeting) return;
    sound.playPop();
    let reason = holidayReason.trim();
    if (nextState && !reason) {
      reason = 'Libur Kegiatan / Ujian Sekolah';
      setHolidayReason(reason);
    }
    setIsHoliday(nextState);
    setShowHolidayModal(false);

    try {
      const { error: holErr } = await supabase
        .from('meetings')
        .update({
          is_holiday: nextState,
          holiday_reason: nextState ? reason : null,
        })
        .eq('id', activeMeeting.id);

      if (holErr) throw holErr;

      sound.playSuccess();
      setSuccessMsg(nextState ? `Status libur sesi "${activeMeeting.title}" berhasil disimpan!` : `Sesi "${activeMeeting.title}" dibuka kembali!`);
      setTimeout(() => setSuccessMsg(null), 3500);
      onMeetingUpdated();
    } catch (err: any) {
      console.error('Error toggling holiday:', err);
      sound.playError();
      setErrorMsg('Gagal mengubah status libur: ' + (err?.message || 'Error'));
      setTimeout(() => setErrorMsg(null), 4000);
    }
  };

  const handleToggleHoliday = () => {
    if (!activeMeeting) return;
    if (!isHoliday) {
      sound.playPop();
      setShowHolidayModal(true);
    } else {
      applyToggleHoliday(false);
    }
  };

  const [showClearSessionModal, setShowClearSessionModal] = useState(false);
  const [isClearingSession, setIsClearingSession] = useState(false);

  // Modal & state untuk Hapus Sesi Pertemuan Permanen
  const [showDeleteMeetingModal, setShowDeleteMeetingModal] = useState(false);
  const [isDeletingMeeting, setIsDeletingMeeting] = useState(false);

  // Target meeting yang akan dihapus berdasarkan selectedMeetingId
  const meetingToDelete = useMemo(() => {
    if (!selectedMeetingId || selectedMeetingId === 'new') return null;
    return meetings.find((m) => m.id === selectedMeetingId) || null;
  }, [selectedMeetingId, meetings]);

  const handleDeleteMeeting = async () => {
    if (!meetingToDelete) return;
    setIsDeletingMeeting(true);
    sound.playPop();

    try {
      // 1. Hapus presensi terkait terlebih dahulu
      await supabase
        .from('attendances')
        .delete()
        .eq('meeting_id', meetingToDelete.id);

      // 2. Hapus baris pertemuan di tabel meetings
      const { error: delErr } = await supabase
        .from('meetings')
        .delete()
        .eq('id', meetingToDelete.id);

      if (delErr) throw delErr;

      // 3. Jika sesi yang dihapus adalah sesi aktif, jadikan sesi terbaru lainnya sebagai sesi aktif
      if (meetingToDelete.is_active) {
        const remaining = meetings.filter((m) => m.id !== meetingToDelete.id);
        const nextActive = remaining.find((m) => !m.is_holiday) || remaining[0];
        if (nextActive) {
          await supabase
            .from('meetings')
            .update({ is_active: true })
            .eq('id', nextActive.id);
          setSelectedMeetingId(nextActive.id);
        } else {
          setSelectedMeetingId('new');
        }
      } else {
        setSelectedMeetingId(activeMeeting?.id || (meetings.length > 0 ? meetings[0].id : 'new'));
      }

      sound.playSuccess();
      setShowDeleteMeetingModal(false);
      setSuccessMsg(`Sesi "${meetingToDelete.title}" berhasil dihapus permanen dari sistem!`);
      setTimeout(() => setSuccessMsg(null), 3500);
      onMeetingUpdated();
      onAttendanceChanged?.();
    } catch (err: any) {
      console.error('Error deleting meeting:', err);
      sound.playError();
      setErrorMsg('Gagal menghapus sesi pertemuan: ' + (err?.message || 'Error'));
      setTimeout(() => setErrorMsg(null), 4000);
    } finally {
      setIsDeletingMeeting(false);
    }
  };

  const handleClearSessionAttendances = async () => {
    if (!activeMeeting) return;
    setIsClearingSession(true);
    sound.playPop();

    try {
      const { error } = await supabase
        .from('attendances')
        .delete()
        .eq('meeting_id', activeMeeting.id);

      if (error) throw error;

      sound.playSuccess();
      setShowClearSessionModal(false);
      setSuccessMsg(`Presensi pada sesi "${activeMeeting.title}" berhasil dikosongkan!`);
      setTimeout(() => setSuccessMsg(null), 3500);
      onAttendanceChanged?.();
    } catch (err: any) {
      console.error('Error clearing session attendances:', err);
      sound.playError();
      setErrorMsg('Gagal mengosongkan presensi sesi: ' + (err?.message || 'Error'));
      setTimeout(() => setErrorMsg(null), 4000);
    } finally {
      setIsClearingSession(false);
    }
  };

  const handleSaveMeeting = async (e?: React.FormEvent, forceActivate?: boolean) => {
    if (e) e.preventDefault();
    setIsLoading(true);
    setSuccessMsg(null);
    setErrorMsg(null);

    try {
      const isExisting = Boolean(selectedMeetingId && selectedMeetingId !== 'new');
      // Tentukan apakah sesi ini akan menjadi sesi aktif atau tetap arsip
      const willBeActive = isExisting ? (forceActivate ?? isSelectedActive) : true;

      // Jika sesi ini dijadikan aktif, nonaktifkan sesi aktif lainnya terlebih dahulu (bebas error UUID 'new')
      if (willBeActive) {
        if (isExisting && selectedMeetingId) {
          await supabase
            .from('meetings')
            .update({ is_active: false })
            .neq('id', selectedMeetingId);
        } else {
          await supabase
            .from('meetings')
            .update({ is_active: false })
            .eq('is_active', true);
        }
      }

      const cleanStudentTok = token.trim().toUpperCase();
      const cleanHalfTok = halfToken.trim().toUpperCase();
      const cleanMentorTok = mentorTokenInput.trim().toUpperCase();

      if (cleanHalfTok && cleanHalfTok === cleanStudentTok) {
        sound.playError();
        setErrorMsg('Token Izin Setengah tidak boleh sama dengan Token Siswa Hadir Penuh!');
        setIsLoading(false);
        return;
      }

      if (cleanHalfTok && cleanMentorTok && cleanHalfTok === cleanMentorTok) {
        sound.playError();
        setErrorMsg('Token Izin Setengah tidak boleh sama dengan Token Pengurus A20!');
        setIsLoading(false);
        return;
      }

      const basePayload = {
        meeting_date: meetingDate || targetWed.dateStr,
        title: title.trim(),
        token: cleanStudentTok,
        half_token: cleanHalfTok || null,
        mentor_token: cleanMentorTok,
        word_of_the_day: word.trim(),
        word_meaning: meaning.trim(),
        is_active: willBeActive,
      };

      const isSchemaError = (err: any) => {
        if (!err) return false;
        const msg = (err.message || '').toLowerCase();
        return (
          msg.includes('holiday') ||
          msg.includes('column') ||
          msg.includes('schema cache') ||
          msg.includes('does not exist')
        );
      };

      if (isExisting) {
        // Update existing meeting (graceful fallback if holiday columns don't exist yet)
        let { error } = await supabase
          .from('meetings')
          .update({
            ...basePayload,
            is_holiday: isHoliday,
            holiday_reason: isHoliday ? holidayReason.trim() : null,
          })
          .eq('id', selectedMeetingId);

        if (error && isSchemaError(error)) {
          const retry = await supabase
            .from('meetings')
            .update(basePayload)
            .eq('id', selectedMeetingId);
          error = retry.error;
        }

        if (error) throw error;
      } else {
        // Create brand new meeting: nonaktifkan sesi lama agar hanya 1 sesi yang is_active
        await supabase.from('meetings').update({ is_active: false }).eq('is_active', true);

        let { data: insertedMeeting, error } = await supabase
          .from('meetings')
          .insert({
            ...basePayload,
            is_holiday: isHoliday,
            holiday_reason: isHoliday ? holidayReason.trim() : null,
          })
          .select()
          .single();

        if (error && isSchemaError(error)) {
          const retry = await supabase
            .from('meetings')
            .insert(basePayload)
            .select()
            .single();
          error = retry.error;
          insertedMeeting = retry.data;
        }

        if (error) throw error;
        if (insertedMeeting?.id) {
          setSelectedMeetingId(insertedMeeting.id);
        }
      }

      // Sync mentor token (hanya jika sesi ini aktif)
      if (willBeActive) {
        // Sync cryptographic hash to system_secrets via Super Admin RPC (SSOT = meetings.mentor_token)
        const cleanMentorTok = mentorTokenInput.trim().toUpperCase();
        try {
          await supabase.rpc('update_mentor_token', { new_token: cleanMentorTok });
        } catch (rpcErr) {
          console.warn('Could not sync mentor token to system_secrets RPC:', rpcErr);
        }

        onMentorTokenUpdated(cleanMentorTok);
      }

      sound.playSuccess();
      if (willBeActive) {
        setSuccessMsg(`Sesi "${title}" berhasil disimpan dan dijadikan Sesi Aktif!`);
      } else {
        setSuccessMsg(`Catatan arsip "${title}" berhasil diperbarui (tetap tersimpan sebagai arsip).`);
      }
      onMeetingUpdated();
      setTimeout(() => setSuccessMsg(null), 3500);
    } catch (err: any) {
      console.error('Error saving meeting:', err);
      sound.playError();
      setErrorMsg('Gagal menyimpan sesi: ' + (err?.message || 'Terjadi kesalahan'));
      setTimeout(() => setErrorMsg(null), 5000);
    } finally {
      setIsLoading(false);
      setShowActivateConfirmModal(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPin.trim() || newPin.length < 4) return;
    sound.playPop();

    const cleanNewPin = newPin.trim();

    // 1. Prioritize Server-Side update_mentor_pin RPC
    const { error: rpcError } = await supabase.rpc('update_mentor_pin', {
      current_pin: currentPin || '',
      new_pin: cleanNewPin,
    });

    if (!rpcError) {
      onPinUpdated(cleanNewPin);
      setNewPin('');
      setPinSuccess(true);
      setTimeout(() => setPinSuccess(false), 3000);
    } else {
      // Fallback if RPC not yet created
      const { error } = await supabase
        .from('app_settings')
        .upsert({ key: 'mentor_pin', value: cleanNewPin });

      if (!error) {
        onPinUpdated(cleanNewPin);
        setNewPin('');
        setPinSuccess(true);
        setTimeout(() => setPinSuccess(false), 3000);
      }
    }
  };

  const displaySessionDate = activeMeeting?.meeting_date 
    ? formatMeetingDateIndo(activeMeeting.meeting_date)
    : targetWed.formattedIndo;

  return (
    <div className="space-y-6">
      {/* Schedule Automation Banner */}
      <div className="p-5 rounded-3xl bg-white border-2 border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-600" />
            <h4 className="font-black text-slate-900 text-sm">Jadwal Operasional Eskul</h4>
            <span className="text-[10px] font-black px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
              Setiap Rabu (15:40 - 18:00 WIB)
            </span>
          </div>
          <p className="text-xs font-bold text-slate-500">
            Status Sistem: <span className={`font-black ${
              scheduleStatus.badgeColor === 'emerald' ? 'text-emerald-600' :
              scheduleStatus.badgeColor === 'amber' ? 'text-amber-600' :
              scheduleStatus.badgeColor === 'rose' ? 'text-rose-600' : 'text-slate-600'
            }`}>{scheduleStatus.statusText}</span>
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (!isManualBypass) sound.playSuccess();
              else sound.playPop();
              onToggleManualBypass(!isManualBypass);
            }}
            title="Buka pintu presensi secara manual di luar rentang jadwal normal (Data tersimpan permanen ke pertemuan resmi)"
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-2xl font-black text-xs border transition-all cursor-pointer ${
              isManualBypass
                ? 'bg-amber-500 text-white border-amber-700 shadow-[0_2px_0_0_#b45309]'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{isManualBypass ? '⚡ Override Manual: AKTIF' : '⚡ Buka Manual (Override Jadwal)'}</span>
          </button>
          <span className="text-[10px] font-bold text-slate-400">
            {isManualBypass ? 'Pintu resmi terbuka bebas jam' : 'Saklar darurat jika jam eskul maju/mundur'}
          </span>
        </div>
      </div>

      {/* Dual Active Token Hero Card */}
      <div className="p-6 rounded-3xl bg-slate-900 text-white border-2 border-slate-700 shadow-[0_6px_0_0_#0f172a] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 bg-emerald-950 px-2.5 py-0.5 rounded-md border border-emerald-800">
                Sesi Terjadwal English Club
              </span>
              <span className="text-xs font-bold text-indigo-300 bg-indigo-950/80 px-2.5 py-0.5 rounded-md border border-indigo-800">
                📅 {displaySessionDate}
              </span>
            </div>
            <h3 className="text-lg font-black text-white mt-1">
              {activeMeeting ? activeMeeting.title : 'Weekly Gathering'}
            </h3>
            <p className="text-xs text-slate-400">
              {isHoliday ? (
                <span className="text-amber-400 font-bold">
                  🏖️ Status: Sesi Ini Diliburkan ({holidayReason || 'Libur Kegiatan / Ujian'})
                </span>
              ) : (
                <span className="text-emerald-400 font-bold">
                  🟢 Status: Sesi Berjalan Terjadwal
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleHoliday}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl font-black text-xs border transition-all cursor-pointer ${
                isHoliday
                  ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-700 shadow-[0_3px_0_0_#b45309]'
                  : 'bg-rose-950/80 hover:bg-rose-900 text-rose-200 border-rose-800 shadow-[0_3px_0_0_#4c0519]'
              } active:translate-y-0.5`}
            >
              <span>
                {isHoliday
                  ? '🏖️ Sesi Diliburkan (Klik untuk Buka Kembali)'
                  : `🌴 Liburkan Sesi: ${displaySessionDate}`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setShowClearSessionModal(true);
              }}
              title="Kosongkan data presensi khusus sesi ini saja (Opsi B)"
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl font-black text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-600 shadow-[0_2px_0_0_#334155] active:translate-y-0.5 transition-all cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span className="hidden sm:inline">Kosongkan Presensi Sesi</span>
              <span className="sm:hidden">Kosongkan</span>
            </button>
          </div>
        </div>

        {/* Triple Tokens Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Token Siswa (A21) */}
          <div className="p-4 rounded-2xl bg-slate-800/80 border border-slate-700 space-y-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                1. Token Hadir Penuh (A21)
              </span>
              <span className="text-[10px] font-black px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700 shrink-0">
                17:30 WIB
              </span>
            </div>
            <div className="text-2xl font-black text-emerald-400 font-mono tracking-wider truncate">
              {isHoliday ? (
                <span className="text-slate-500 text-lg">LIBUR (NONAKTIF)</span>
              ) : activeMeeting?.is_active ? (
                activeMeeting.token
              ) : (
                'NONAKTIF'
              )}
            </div>
            <p className="text-[11px] font-bold text-slate-400">
              Untuk adik kelas yang mengikuti eskul sampai selesai.
            </p>
          </div>

          {/* Token Izin Setengah (A21) */}
          <div className="p-4 rounded-2xl bg-slate-800/80 border border-sky-700/70 space-y-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-sky-300">
                2. Token Setengah Sesi (A21)
              </span>
              <span className="text-[10px] font-black px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800 shrink-0">
                Bisa Mentor Lihat
              </span>
            </div>
            <div className="text-2xl font-black text-sky-400 font-mono tracking-wider truncate">
              {isHoliday ? (
                <span className="text-slate-500 text-lg">LIBUR (NONAKTIF)</span>
              ) : activeMeeting?.is_active ? (
                activeMeeting.half_token || 'BELUM DIATUR'
              ) : (
                'NONAKTIF'
              )}
            </div>
            <p className="text-[11px] font-bold text-sky-200/80">
              Token mandiri adik kelas yang izin pulang awal / setengah sesi.
            </p>
          </div>

          {/* Token Khusus Pengurus (A20) */}
          <div className="p-4 rounded-2xl bg-slate-800/80 border border-slate-700 space-y-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                3. Token Pengurus (A20)
              </span>
              <span className="text-[10px] font-black px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800 shrink-0">
                18:00 WIB
              </span>
            </div>
            <div className="text-2xl font-black text-amber-300 font-mono tracking-wider truncate">
              {isHoliday ? (
                <span className="text-slate-500 text-lg">LIBUR (NONAKTIF)</span>
              ) : activeMeeting?.is_active ? (
                mentorToken
              ) : (
                'NONAKTIF'
              )}
            </div>
            <p className="text-[11px] font-bold text-amber-200/80">
              Kelonggaran spesial s.d. jam 6 sore untuk evaluasi &amp; piket aula.
            </p>
          </div>
        </div>
      </div>

      {/* Form Setup Pertemuan */}
      <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-200">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <Sparkles className="w-5 h-5 text-amber-500 shrink-0" />
              <h3 className="font-black text-slate-900 text-lg">
                Atur Sesi Pertemuan & Token
              </h3>
              {isSelectedActive && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Sesi Aktif Saat Ini
                </span>
              )}
              {isArchiveSession && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-slate-100 text-slate-700 border border-slate-300">
                  📁 Arsip Pertemuan Lalu (Tutup)
                </span>
              )}
              {isNewSession && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-100 text-indigo-800 border border-indigo-300">
                  ✨ Mode Sesi Baru
                </span>
              )}
            </div>
            <p className="text-xs font-bold text-slate-500 mt-0.5">
              {isSelectedActive
                ? 'Sesi ini sedang aktif digunakan oleh adik kelas di portal publik presensi.'
                : isArchiveSession
                ? 'Membuka arsip sesi lampau. Menyimpan di sini aman dan tidak akan mengaktifkan sesi ke publik.'
                : 'Menyiapkan pertemuan baru untuk pekan depan.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {meetings.length > 0 && (
              <div className="flex items-center gap-2 bg-slate-100 px-3.5 py-2 rounded-2xl border-2 border-slate-300 min-h-[44px]">
                <Calendar className="w-4 h-4 text-indigo-600 shrink-0" />
                <span className="text-xs font-black text-slate-500 uppercase">Sesi:</span>
                <select
                  value={selectedMeetingId}
                  onChange={(e) => handleSelectMeeting(e.target.value)}
                  className="bg-transparent text-xs sm:text-sm font-black text-slate-800 focus:outline-none cursor-pointer max-w-[240px] truncate"
                >
                  {meetings.map((m) => {
                    const isMActive = m.id === activeMeeting?.id;
                    const dateFormatted = m.meeting_date ? formatMeetingDateIndo(m.meeting_date) : m.title;
                    return (
                      <option key={m.id} value={m.id}>
                        {isMActive ? '🟢 [AKTIF] ' : '📁 [ARSIP] '}
                        {dateFormatted}
                      </option>
                    );
                  })}
                  <option value="new">➕ Buat Sesi Baru (Pekan Depan)</option>
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={handleStartNewSession}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl font-black text-xs sm:text-sm bg-indigo-600 hover:bg-indigo-700 text-white shadow-[0_3px_0_0_#3730a3] active:translate-y-0.5 transition-all cursor-pointer min-h-[44px]"
              title="Buka sesi baru untuk pertemuan hari Rabu berikutnya"
            >
              <Plus className="w-4 h-4" />
              <span>➕ Buka Sesi Baru Pekan Depan</span>
            </button>
          </div>
        </div>

        {selectedMeetingId === 'new' && (
          <div className="mb-4 p-3.5 rounded-2xl bg-indigo-50 border-2 border-indigo-200 text-indigo-900 text-xs font-bold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                <strong>Mode Sesi Baru:</strong> Form ini disiapkan untuk menambah pertemuan baru ke database tanpa menimpa sesi lama.
              </span>
            </div>
            {activeMeeting && (
              <button
                type="button"
                onClick={() => handleSelectMeeting(activeMeeting.id)}
                className="text-[11px] font-black text-indigo-700 hover:underline shrink-0"
              >
                Kembali ke Sesi Aktif
              </button>
            )}
          </div>
        )}

        {isHoliday && (
          <div className="mb-4 p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-300 space-y-1.5">
            <label className="block text-xs font-black text-amber-900 uppercase tracking-wider">
              Alasan Pertemuan Libur (Ditampilkan ke Siswa)
            </label>
            <input
              type="text"
              value={holidayReason}
              onChange={(e) => setHolidayReason(e.target.value)}
              placeholder="Contoh: Libur Ujian Tengah Semester (PTS) / Tanggal Merah"
              className="w-full px-3.5 py-2 bg-white border border-amber-300 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
            />
          </div>
        )}

        <form onSubmit={handleSaveMeeting} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                Judul Sesi Pertemuan
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Weekly English Gathering #1"
                className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:bg-white focus:border-slate-800 focus:outline-none"
                required
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Tanggal Sesi (Hari Rabu)
                </label>
                <span className="text-[11px] font-bold text-indigo-600">
                  {formatMeetingDateIndo(meetingDate)}
                </span>
              </div>
              <input
                type="date"
                value={meetingDate}
                onChange={(e) => setMeetingDate(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:bg-white focus:border-slate-800 focus:outline-none"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Input Token Siswa Penuh */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Token Siswa Penuh
                </label>
                <button
                  type="button"
                  onClick={handleRandomStudentToken}
                  className="flex items-center gap-1 text-[11px] font-black text-emerald-600 hover:text-emerald-700"
                >
                  <Dices className="w-3 h-3" />
                  <span>Acak</span>
                </button>
              </div>
              <input
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value.toUpperCase())}
                placeholder="EAGLE21"
                className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-base font-black tracking-wider text-slate-900 uppercase focus:bg-white focus:border-slate-800 focus:outline-none"
              />
            </div>

            {/* Input Token Izin Setengah */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Token Izin Setengah
                </label>
                <button
                  type="button"
                  onClick={handleRandomHalfToken}
                  className="flex items-center gap-1 text-[11px] font-black text-sky-600 hover:text-sky-700"
                >
                  <Dices className="w-3 h-3" />
                  <span>Acak</span>
                </button>
              </div>
              <input
                type="text"
                value={halfToken}
                onChange={(e) => setHalfToken(e.target.value.toUpperCase())}
                placeholder="HALF21"
                className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-base font-black tracking-wider text-sky-900 uppercase focus:bg-white focus:border-sky-700 focus:outline-none"
              />
            </div>

            {/* Input Token Pengurus */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Token Pengurus A20
                </label>
                <button
                  type="button"
                  onClick={handleRandomMentorToken}
                  className="flex items-center gap-1 text-[11px] font-black text-amber-600 hover:text-amber-700"
                >
                  <Dices className="w-3 h-3" />
                  <span>Acak</span>
                </button>
              </div>
              <input
                type="text"
                value={mentorTokenInput}
                onChange={(e) => setMentorTokenInput(e.target.value.toUpperCase())}
                placeholder="TOKEN BARU"
                className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-base font-black tracking-wider text-amber-900 uppercase focus:bg-white focus:border-slate-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Word of the Day (Idiom)
                </label>
                <button
                  type="button"
                  onClick={handleRandomIdiom}
                  className="flex items-center gap-1 text-[11px] font-black text-amber-600 hover:text-amber-700"
                >
                  <Dices className="w-3 h-3" />
                  <span>Acak dari Bank Idiom</span>
                </button>
              </div>
              <input
                type="text"
                value={word}
                onChange={(e) => setWord(e.target.value)}
                placeholder="Break a leg! (Semoga sukses!)"
                className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:bg-white focus:border-slate-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                Arti & Penjelasan Idiom
              </label>
              <input
                type="text"
                value={meaning}
                onChange={(e) => setMeaning(e.target.value)}
                placeholder="Arti singkat dalam bahasa Indonesia..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:bg-white focus:border-slate-800 focus:outline-none"
              />
            </div>
          </div>

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border-2 border-rose-300 text-rose-800 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <TactileButton
              type="submit"
              variant={isArchiveSession ? 'slate' : 'brand'}
              size="md"
              disabled={isLoading}
              className="w-full sm:w-auto"
            >
              {isLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : isArchiveSession ? (
                <>
                  <Check className="w-4 h-4 text-slate-700" />
                  <span>Simpan Catatan Arsip Saja (Tetap Tutup)</span>
                </>
              ) : isNewSession ? (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Terbitkan & Jadikan Sesi Aktif</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Simpan Perubahan Sesi & Kedua Token</span>
                </>
              )}
            </TactileButton>

            {/* Tombol Khusus untuk Arsip: Jadikan Sesi Aktif dengan Konfirmasi */}
            {isArchiveSession && (
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setShowActivateConfirmModal(true);
                }}
                disabled={isLoading || isDeletingMeeting}
                className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl font-black text-xs bg-amber-50 hover:bg-amber-100 text-amber-900 border-2 border-amber-300 shadow-[0_2px_0_0_#f59e0b] active:translate-y-0.5 transition-all cursor-pointer"
              >
                <Zap className="w-4 h-4 text-amber-600" />
                <span>⚡ Jadikan Sesi Aktif di Portal Siswa</span>
              </button>
            )}

            {/* Tombol Hapus Sesi Pertemuan (Hanya untuk sesi yang sudah ada di database) */}
            {!isNewSession && meetingToDelete && (
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setShowDeleteMeetingModal(true);
                }}
                disabled={isLoading || isDeletingMeeting}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl font-black text-xs bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-900 border-2 border-rose-300 shadow-[0_2px_0_0_#f43f5e] active:translate-y-0.5 transition-all cursor-pointer sm:ml-auto"
                title="Hapus permanen pertemuan ini beserta presensinya dari database"
              >
                <Trash2 className="w-4 h-4 text-rose-600" />
                <span>Hapus Sesi Pertemuan</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Global Club Settings */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Toggle Pendaftaran */}
        <div className="p-5 rounded-3xl bg-white border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] flex items-center justify-between">
          <div>
            <h4 className="font-black text-slate-900 text-sm">Pendaftaran Anggota Baru</h4>
            <p className="text-xs font-bold text-slate-500 mt-0.5">
              Status: <span className={isRegistrationOpen ? 'text-emerald-600 font-black' : 'text-slate-500 font-bold'}>
                {isRegistrationOpen ? 'DIBUKA' : 'DITUTUP'}
              </span>
            </p>
          </div>

          <button
            onClick={() => {
              sound.playPop();
              onToggleRegistration(!isRegistrationOpen);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-black border transition-all cursor-pointer ${
              isRegistrationOpen
                ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border-emerald-300 shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
            }`}
          >
            {isRegistrationOpen ? 'Tutup Pendaftaran' : 'Buka Pendaftaran'}
          </button>
        </div>

        {/* Ubah PIN Akses Mentor */}
        <div className="p-5 rounded-3xl bg-white border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0]">
          <h4 className="font-black text-slate-900 text-sm mb-1">Ganti PIN Portal Mentor</h4>
          <p className="text-[11px] font-bold text-slate-400 mb-3">
            Status PIN: <span className="font-mono font-black text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">TERLINDUNGI (RPC)</span>
          </p>

          <form onSubmit={handleChangePin} className="flex items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={8}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder="PIN Baru..."
              className="flex-1 px-3 py-1.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-slate-800 focus:outline-none"
            />
            <button
              type="submit"
              disabled={newPin.length < 4}
              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-black transition-colors"
            >
              Simpan
            </button>
          </form>

          {pinSuccess && (
            <p className="text-[10px] font-black text-emerald-600 mt-2 flex items-center gap-1">
              <Check className="w-3 h-3" /> PIN berhasil diperbarui!
            </p>
          )}
        </div>
      </div>

      {/* Tactile Holiday Confirmation Modal */}
      {showHolidayModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-2xl max-w-md w-full p-6 text-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-2xl">🌴</span>
                <h3 className="font-black text-slate-900 text-base">Konfirmasi Liburkan Sesi</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowHolidayModal(false)}
                className="p-1 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <p className="font-bold">
                Apakah kamu yakin ingin meliburkan sesi <span className="font-black">"{activeMeeting?.title || 'Weekly Gathering'}"</span> untuk hari <span className="font-black">{activeMeeting?.meeting_date ? formatMeetingDateIndo(activeMeeting.meeting_date) : targetWed.formattedIndo}</span>?
              </p>
              <p className="text-[11px] text-amber-800/80">
                Presensi pada sesi tersebut akan ditutup, dan <strong>TIDAK AKAN</strong> dihitung alpa di Rekap Rapor Bulanan adik kelas.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                Alasan Libur (Ditampilkan ke Siswa)
              </label>
              <input
                type="text"
                value={holidayReason}
                onChange={(e) => setHolidayReason(e.target.value)}
                placeholder="Misal: Ujian Sekolah, Libur Nasional, Classmeeting..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-slate-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowHolidayModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-black text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => applyToggleHoliday(true)}
                className="px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white shadow-[0_3px_0_0_#9f1239] active:translate-y-0.5 transition-all cursor-pointer"
              >
                Ya, Liburkan Sesi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tactile Scoped Session Reset Modal (Opsi B) */}
      {showClearSessionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-2xl max-w-md w-full p-6 text-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-2xl">🗑️</span>
                <h3 className="font-black text-slate-900 text-base">
                  Kosongkan Presensi Sesi Ini?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowClearSessionModal(false)}
                className="p-1 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <p className="font-bold">
                Apakah kamu yakin ingin mengosongkan seluruh data presensi untuk sesi <span className="font-black">"{activeMeeting?.title || 'Sesi Terpilih'}"</span>?
              </p>
              <p className="text-[11px] text-amber-800/80">
                Tindakan ini terisolasi hanya pada sesi pertemuan ini (Opsi B). Riwayat pertemuan lain dan Master Data 165 siswa tetap 100% aman tersimpan.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowClearSessionModal(false)}
                disabled={isClearingSession}
                className="px-4 py-2 rounded-xl text-xs font-black text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleClearSessionAttendances}
                disabled={isClearingSession}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white shadow-[0_3px_0_0_#9f1239] active:translate-y-0.5 transition-all cursor-pointer"
              >
                {isClearingSession ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Mengosongkan...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Ya, Kosongkan Sesi Ini</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tactile Delete Meeting Modal */}
      {showDeleteMeetingModal && meetingToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-2xl max-w-md w-full p-6 text-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-2xl">⚠️</span>
                <h3 className="font-black text-slate-900 text-base">
                  Hapus Sesi Pertemuan?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteMeetingModal(false)}
                className="p-1 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-200 text-xs text-rose-900 space-y-2">
              <p className="font-bold">
                Apakah kamu yakin ingin menghapus permanen sesi <span className="font-black">"{meetingToDelete.title}"</span> ({meetingToDelete.meeting_date})?
              </p>
              <p className="text-[11px] text-rose-800/80 leading-relaxed">
                Tindakan ini akan <strong>menghapus baris pertemuan dari database</strong> beserta seluruh riwayat presensi yang terhubung ke sesi ini. Tindakan ini permanen dan tidak dapat dibatalkan.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteMeetingModal(false)}
                disabled={isDeletingMeeting}
                className="px-4 py-2 rounded-xl text-xs font-black text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteMeeting}
                disabled={isDeletingMeeting}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white shadow-[0_3px_0_0_#9f1239] active:translate-y-0.5 transition-all cursor-pointer"
              >
                {isDeletingMeeting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menghapus dari Database...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Ya, Hapus Sesi Ini</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Jadikan Sesi Aktif */}
      {showActivateConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-2xl max-w-md w-full p-6 text-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-2xl">⚡</span>
                <h3 className="font-black text-slate-900 text-base">
                  Jadikan Sesi Ini Aktif?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowActivateConfirmModal(false)}
                className="p-1 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <p className="font-bold">
                Kamu akan mengaktifkan sesi <span className="font-black">"{title}"</span> ({formatMeetingDateIndo(meetingDate)}) sebagai Sesi Aktif di Portal Siswa.
              </p>
              <p className="text-[11px] text-amber-800/80">
                Sesi yang sedang berjalan saat ini akan dinonaktifkan (menjadi arsip). Adik kelas yang membuka beranda atau melakukan presensi akan diarahkan ke sesi ini dengan token <strong>{token}</strong>.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowActivateConfirmModal(false)}
                disabled={isLoading}
                className="px-4 py-2 rounded-xl text-xs font-black text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => handleSaveMeeting(undefined, true)}
                disabled={isLoading}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-600 text-white shadow-[0_3px_0_0_#b45309] active:translate-y-0.5 transition-all cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Mengaktifkan...</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-3.5 h-3.5" />
                    <span>Ya, Jadikan Sesi Aktif</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
