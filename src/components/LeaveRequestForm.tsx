import React, { useState, useMemo } from 'react';
import { Search, Upload, CheckCircle2, AlertCircle, RefreshCw, FileImage } from 'lucide-react';
import { Member, Meeting, LeaveReasonType } from '../types/database';
import { TactileButton } from './TactileButton';
import { sound } from '../lib/audio';
import { supabase } from '../lib/supabase';
import { buildLeavePhotoPath, compressPermitImage, PERMIT_BUCKET } from '../lib/leave';

interface LeaveRequestFormProps {
  members: Member[];
  activeMeeting: Meeting;
}

const REASONS: { value: LeaveReasonType; label: string }[] = [
  { value: 'sakit', label: 'Sakit' },
  { value: 'izin', label: 'Izin Keluarga' },
  { value: 'lomba', label: 'Tugas / Lomba' },
  { value: 'lainnya', label: 'Lainnya' },
];

export const LeaveRequestForm: React.FC<LeaveRequestFormProps> = ({ members, activeMeeting }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [reasonType, setReasonType] = useState<LeaveReasonType>('sakit');
  const [note, setNote] = useState('');
  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedOk, setSubmittedOk] = useState(false);

  const studentMembers = useMemo(
    () => members.filter((m) => m.generation === 21 && m.status === 'active'),
    [members]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return studentMembers
      .filter((m) => m.name.toLowerCase().includes(q) || m.class_name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [searchQuery, studentMembers]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setIsCompressing(true);
    try {
      const blob = await compressPermitImage(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setCompressedBlob(blob);
      setPreviewUrl(URL.createObjectURL(blob));
      sound.playPop();
    } catch (err: any) {
      sound.playError();
      setCompressedBlob(null);
      setErrorMsg(err?.message || 'Gagal memproses foto surat.');
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!selectedMember) {
      sound.playError();
      setErrorMsg('Cari dan pilih namamu terlebih dahulu.');
      return;
    }
    if (!compressedBlob) {
      sound.playError();
      setErrorMsg('Wajib unggah foto surat izin terlebih dahulu.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { data: checkRes, error: checkErr } = await supabase.rpc('can_submit_leave_request', {
        p_meeting_id: activeMeeting.id,
        p_member_id: selectedMember.id,
      });
      if (checkErr) throw checkErr;
      if (!checkRes?.allowed) {
        throw new Error(checkRes?.message || 'Tidak dapat mengirim pengajuan izin saat ini.');
      }

      const photoPath = buildLeavePhotoPath(activeMeeting.id, crypto.randomUUID(), 'jpg');
      const { error: upErr } = await supabase.storage
        .from(PERMIT_BUCKET)
        .upload(photoPath, compressedBlob, { contentType: 'image/jpeg', upsert: false });

      if (upErr) throw new Error('Gagal mengunggah foto surat: ' + upErr.message);

      const { data: res, error: rpcErr } = await supabase.rpc('submit_leave_request', {
        p_meeting_id: activeMeeting.id,
        p_member_id: selectedMember.id,
        p_reason_type: reasonType,
        p_note: note.trim() || null,
        p_photo_path: photoPath,
      });

      if (rpcErr) throw rpcErr;
      if (!res?.success) {
        throw new Error(res?.message || 'Pengajuan izin gagal dikirim.');
      }

      sound.playSuccess();
      setSubmittedOk(true);
      setSelectedMember(null);
      setNote('');
      setCompressedBlob(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    } catch (err: any) {
      sound.playError();
      setErrorMsg(err?.message || 'Terjadi gangguan saat mengirim pengajuan izin.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submittedOk) {
    return (
      <div className="bg-white rounded-3xl border-2 border-emerald-300 shadow-[0_6px_0_0_#a7f3d0] p-7 text-center space-y-3">
        <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
        <h2 className="text-xl font-black text-slate-900">Pengajuan Izin Terkirim!</h2>
        <p className="text-xs font-bold text-slate-600 max-w-sm mx-auto leading-relaxed">
          Foto suratmu sudah masuk secara privat ke Sekretaris untuk diverifikasi &amp; di-ACC. Foto otomatis terhapus dari server 7 hari setelah diproses.
        </p>
        <TactileButton
          type="button"
          variant="white"
          size="sm"
          onClick={() => setSubmittedOk(false)}
        >
          Ajukan Izin Lain
        </TactileButton>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-[0_6px_0_0_#e2e8f0] p-5 sm:p-7">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5">
            1. Cari &amp; Pilih Namamu
          </label>
          {selectedMember ? (
            <div className="flex items-center justify-between p-3 bg-blue-50 border-2 border-blue-300 rounded-2xl">
              <div>
                <div className="font-black text-sm text-slate-900">{selectedMember.name}</div>
                <div className="text-xs font-bold text-blue-700">{selectedMember.class_name}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMember(null)}
                className="px-3 py-1 rounded-xl bg-white border border-slate-200 text-xs font-black text-slate-700 cursor-pointer"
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
                placeholder="Ketik minimal 2 huruf nama / kelas..."
                className="w-full pl-10 pr-4 py-3 bg-slate-50 border-2 border-slate-200 rounded-2xl text-sm font-bold text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
              />
              {searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border-2 border-slate-200 rounded-2xl shadow-xl overflow-hidden z-20">
                  {searchResults.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setSelectedMember(m);
                        setSearchQuery('');
                      }}
                      className="w-full px-4 py-2.5 text-left flex items-center justify-between hover:bg-blue-50 border-b border-slate-100 last:border-b-0 cursor-pointer"
                    >
                      <span className="text-xs font-black text-slate-900">{m.name}</span>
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

        <div>
          <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5">
            2. Alasan Tidak Hadir
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {REASONS.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => {
                  sound.playPop();
                  setReasonType(r.value);
                }}
                className={`py-2 px-3 rounded-xl border-2 text-xs font-black cursor-pointer ${
                  reasonType === r.value
                    ? 'bg-blue-600 text-white border-blue-800'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5">
            3. Foto Surat Izin (Otomatis Dikompres)
          </label>
          <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50/40 hover:bg-blue-50 cursor-pointer transition-colors">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            {isCompressing ? (
              <span className="text-xs font-black text-blue-700 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin" />
                Mengompres foto...
              </span>
            ) : previewUrl && compressedBlob ? (
              <div className="space-y-2 text-center">
                <img
                  src={previewUrl}
                  alt="Pratinjau surat izin"
                  className="max-h-48 mx-auto rounded-xl border border-slate-200 object-contain"
                />
                <span className="text-[11px] font-black text-emerald-700 inline-flex items-center gap-1">
                  <FileImage className="w-3.5 h-3.5" />
                  Siap dikirim ({Math.round(compressedBlob.size / 1024)} KB) — klik untuk ganti foto
                </span>
              </div>
            ) : (
              <>
                <Upload className="w-6 h-6 text-blue-600" />
                <span className="text-xs font-black text-slate-700">
                  Pilih Foto Surat dari Kamera / Galeri
                </span>
                <span className="text-[10px] font-bold text-slate-400">
                  JPG/PNG/WebP • Otomatis diringankan (&lt; 500 KB) &amp; privat
                </span>
              </>
            )}
          </label>
        </div>

        <div>
          <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5">
            4. Keterangan Singkat (Opsional)
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={300}
            placeholder="Contoh: Demam sejak semalam / mewakili lomba sekolah..."
            className="w-full px-4 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-sm font-bold text-slate-800 focus:bg-white focus:border-blue-500 focus:outline-none resize-none"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-rose-50 border-2 border-rose-300 text-rose-800 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <TactileButton
          type="submit"
          size="lg"
          variant="brand"
          disabled={isSubmitting || isCompressing || !selectedMember || !compressedBlob}
          className="w-full py-3.5 text-base"
        >
          {isSubmitting ? (
            <>
              <RefreshCw className="w-5 h-5 animate-spin" />
              <span>Mengirim Pengajuan...</span>
            </>
          ) : (
            <span>Kirim Pengajuan Izin Online</span>
          )}
        </TactileButton>
      </form>
    </div>
  );
};
