import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileImage,
  Download,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Lock,
  Clock,
  Eye,
  X,
} from 'lucide-react';
import { LeaveRequest, Member, Meeting } from '../../types/database';
import { supabase } from '../../lib/supabase';
import { sound } from '../../lib/audio';
import { canApproveLeave, cleanupExpiredLeavePhotos, PERMIT_BUCKET } from '../../lib/leave';

interface LeaveRequestsPanelProps {
  members: Member[];
  targetMeeting: Meeting | null;
  canReview: boolean; // Sekretaris or Super Admin
  reviewerLabel: string;
  onPendingCountChange?: (count: number) => void;
  onApprovedAttendance?: () => void;
}

const REASON_LABELS: Record<LeaveRequest['reason_type'], string> = {
  sakit: 'Sakit',
  izin: 'Izin Keluarga',
  lomba: 'Tugas / Lomba',
  lainnya: 'Lainnya',
};

export const LeaveRequestsPanel: React.FC<LeaveRequestsPanelProps> = ({
  members,
  targetMeeting,
  canReview,
  reviewerLabel,
  onPendingCountChange,
  onApprovedAttendance,
}) => {
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    members.forEach((m) => map.set(m.id, m));
    return map;
  }, [members]);

  const loadRequests = useCallback(async () => {
    if (!targetMeeting?.id) {
      setRequests([]);
      setIsLoading(false);
      onPendingCountChange?.(0);
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('leave_requests')
        .select('*')
        .eq('meeting_id', targetMeeting.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      let rows = (data as LeaveRequest[]) || [];

      if (canReview) {
        const { expiredIds, replacedIds } = await cleanupExpiredLeavePhotos(supabase, rows);
        if (expiredIds.length > 0 || replacedIds.length > 0) {
          rows = rows.map((r) => ({
            ...r,
            photo_path: expiredIds.includes(r.id) ? null : r.photo_path,
            replaced_photo_paths: replacedIds.includes(r.id) ? [] : r.replaced_photo_paths,
          }));
        }
      }

      setRequests(rows);
      onPendingCountChange?.(rows.filter((r) => r.status === 'pending').length);
    } catch (err: any) {
      setNotice({ type: 'error', text: 'Gagal memuat izin online: ' + (err?.message || 'Error') });
    } finally {
      setIsLoading(false);
    }
  }, [targetMeeting?.id, canReview, onPendingCountChange]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const handleDownloadLetter = async (req: LeaveRequest) => {
    if (!canReview || !req.photo_path) return;
    setBusyId(req.id);
    setNotice(null);
    try {
      const { data, error } = await supabase.storage
        .from(PERMIT_BUCKET)
        .createSignedUrl(req.photo_path, 60);
      if (error || !data?.signedUrl) throw error || new Error('Gagal membuat tautan unduhan.');

      const res = await fetch(data.signedUrl);
      if (!res.ok) throw new Error('File surat gagal diunduh.');
      const blob = await res.blob();
      const member = memberMap.get(req.member_id);
      const safeName = (member?.name || 'siswa').replace(/[^a-zA-Z0-9_-]/g, '_');

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `Surat_Izin_${safeName}_${targetMeeting?.meeting_date || 'sesi'}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);

      const { error: rpcErr } = await supabase.rpc('mark_leave_downloaded', { p_request_id: req.id });
      if (rpcErr) throw rpcErr;

      sound.playSuccess();
      setRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, downloaded_at: r.downloaded_at || new Date().toISOString() } : r))
      );
      setNotice({ type: 'success', text: 'Surat berhasil diunduh. Tombol ACC sekarang terbuka!' });
    } catch (err: any) {
      sound.playError();
      setNotice({ type: 'error', text: 'Gagal mengunduh surat: ' + (err?.message || 'Error') });
    } finally {
      setBusyId(null);
    }
  };

  const handlePreview = async (req: LeaveRequest) => {
    if (!canReview || !req.photo_path) return;
    try {
      const { data, error } = await supabase.storage
        .from(PERMIT_BUCKET)
        .createSignedUrl(req.photo_path, 60);
      if (error || !data?.signedUrl) throw error || new Error('Tautan tidak tersedia.');
      setPreviewUrl(data.signedUrl);
    } catch (err: any) {
      sound.playError();
      setNotice({ type: 'error', text: 'Gagal membuka pratinjau: ' + (err?.message || 'Error') });
    }
  };

  const handleReview = async (req: LeaveRequest, decision: 'approved' | 'rejected') => {
    if (!canReview) return;
    if (decision === 'approved' && !canApproveLeave(req)) {
      sound.playError();
      setNotice({ type: 'error', text: 'Wajib klik Download Surat terlebih dahulu sebelum ACC.' });
      return;
    }

    setBusyId(req.id);
    setNotice(null);
    try {
      const { data: res, error } = await supabase.rpc('review_leave_request', {
        p_request_id: req.id,
        p_decision: decision,
        p_reviewer: reviewerLabel,
      });
      if (error) throw error;
      if (!res?.success) {
        throw new Error(res?.message || 'Verifikasi gagal.');
      }

      sound.playSuccess();
      setNotice({
        type: 'success',
        text:
          decision === 'approved'
            ? 'Izin berhasil di-ACC & otomatis tercatat Izin (I)! Foto otomatis terhapus dalam 7 hari.'
            : 'Pengajuan izin ditolak. Foto akan dibersihkan otomatis setelah 7 hari.',
      });
      await loadRequests();
      if (decision === 'approved') onApprovedAttendance?.();
    } catch (err: any) {
      sound.playError();
      setNotice({ type: 'error', text: err?.message || 'Gagal memproses keputusan.' });
    } finally {
      setBusyId(null);
    }
  };

  const filtered = requests.filter((r) => (filterStatus === 'all' ? true : r.status === filterStatus));

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-[0_4px_0_0_#e2e8f0] p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
              <FileImage className="w-5 h-5 text-blue-600" />
              <span>Antrian Izin Online ({targetMeeting?.title || 'Sesi'})</span>
            </h3>
            <p className="text-[11px] font-bold text-slate-500">
              Surat wajib diunduh Sekretaris sebelum ACC, dan file otomatis kedaluwarsa setelah 7 hari.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              loadRequests();
            }}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>

        {!canReview && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Mode Lihat Saja: Download surat &amp; ACC khusus Sekretaris atau Super Admin.</span>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => {
            const count =
              st === 'all' ? requests.length : requests.filter((r) => r.status === st).length;
            const labels = { pending: 'Pending', approved: 'ACC', rejected: 'Ditolak', all: 'Semua' };
            return (
              <button
                key={st}
                type="button"
                onClick={() => {
                  sound.playPop();
                  setFilterStatus(st);
                }}
                className={`px-3 py-1 rounded-xl text-xs font-black border-2 transition-colors cursor-pointer ${
                  filterStatus === st
                    ? 'bg-blue-600 text-white border-blue-800'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {labels[st]} ({count})
              </button>
            );
          })}
        </div>

        {notice && (
          <div
            className={`p-3 rounded-2xl border-2 text-xs font-bold ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            {notice.text}
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="p-10 text-center bg-white rounded-3xl border-2 border-slate-200 text-xs font-bold text-slate-500">
          Memuat pengajuan izin...
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 text-center bg-white rounded-3xl border-2 border-dashed border-slate-300 text-xs font-bold text-slate-500">
          Belum ada pengajuan izin pada filter ini.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((req) => {
            const member = memberMap.get(req.member_id);
            const readyToApprove = canApproveLeave(req);
            const isBusy = busyId === req.id;

            return (
              <div
                key={req.id}
                className="bg-white rounded-2xl border-2 border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-black text-sm text-slate-900">
                      {member?.name || 'Siswa'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-black">
                      {member?.class_name || '-'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-black">
                      {REASON_LABELS[req.reason_type]}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-black ${
                        req.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : req.status === 'rejected'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {req.status === 'approved' ? 'ACC' : req.status === 'rejected' ? 'Ditolak' : 'Pending'}
                    </span>
                  </div>

                  {req.note && (
                    <p className="text-xs font-bold text-slate-600">Catatan: {req.note}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {req.photo_path
                        ? req.photo_expires_at
                          ? `Foto otomatis terhapus setelah ${new Date(req.photo_expires_at).toLocaleDateString('id-ID')}`
                          : 'Foto tersimpan aman (private)'
                        : 'Foto sudah kedaluwarsa & dibersihkan'}
                    </span>
                    {req.downloaded_at && (
                      <span className="text-emerald-600 font-black">• Sudah Diunduh</span>
                    )}
                    {req.reviewed_by && <span>• Oleh {req.reviewed_by}</span>}
                  </div>
                </div>

                {canReview && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {req.photo_path && (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePreview(req)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Lihat</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDownloadLetter(req)}
                          className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black inline-flex items-center gap-1 border border-blue-800 cursor-pointer disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{req.downloaded_at ? 'Unduh Ulang' : 'Download Surat'}</span>
                        </button>
                      </>
                    )}

                    {req.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy || !readyToApprove}
                          onClick={() => handleReview(req, 'approved')}
                          title={readyToApprove ? 'Setujui izin ini' : 'Download surat dulu sebelum ACC'}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>ACC</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReview(req, 'rejected')}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 text-xs font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Tolak</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="relative max-w-lg w-full bg-white rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-800">Pratinjau Surat Izin</span>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={previewUrl} alt="Foto surat izin" className="w-full max-h-[70vh] object-contain rounded-2xl border border-slate-200" />
          </div>
        </div>
      )}
    </div>
  );
};
