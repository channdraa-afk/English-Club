import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Wallet,
  Plus,
  Trash2,
  Download,
  RefreshCw,
  Search,
  Check,
  X,
  Receipt,
  Coins,
  Copy,
  MessageSquare,
} from 'lucide-react';
import { Member, Meeting, TreasuryExpense, TreasuryMethod, TreasuryPayment } from '../../types/database';
import { supabase } from '../../lib/supabase';
import { sound } from '../../lib/audio';
import { TactileButton } from '../TactileButton';
import { getWibDateString, getWibMonthString } from '../../lib/schedule';
import { sanitizeCSV } from '../../lib/csv';
import {
  buildTreasurySummaryWA,
  buildPersonalTreasuryReminderWA,
  copyTextToClipboard,
} from '../../lib/whatsapp';
import {
  DUES_AMOUNT,
  TREASURY_START_MONTH,
  formatRupiah,
  meetingBillingKey,
  monthBillingKey,
  allocateRapelSlots,
  computeTreasurySummary,
  computeMemberArrears,
  buildMonthOptions,
} from '../../lib/treasury';

interface TreasuryPanelProps {
  members: Member[];
  meetings: Meeting[];
  recorderLabel: string;
}

const METHOD_LABELS: Record<TreasuryMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
  exempt: 'Dispen',
};

const EXPENSE_CATEGORIES = ['Fotokopi / Materi', 'Hadiah Kuis', 'Konsumsi', 'Acara Besar', 'Operasional'];

export const TreasuryPanel: React.FC<TreasuryPanelProps> = ({
  members,
  meetings,
  recorderLabel,
}) => {
  const currentMonthWib = getWibMonthString();
  const [subTab, setSubTab] = useState<'a21' | 'a20' | 'ledger'>('a21');
  const [payments, setPayments] = useState<TreasuryPayment[]>([]);
  const [expenses, setExpenses] = useState<TreasuryExpense[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState('all');
  const [onlyUnpaid, setOnlyUnpaid] = useState(false);

  // Active billing targets (start from TREASURY_START_MONTH so 2026 sessions aren't billed retroactively)
  const activeMeetings = useMemo(
    () =>
      meetings
        .filter(
          (m) =>
            !m.is_holiday &&
            m.meeting_date &&
            m.meeting_date.slice(0, 7) >= TREASURY_START_MONTH
        )
        .sort((a, b) => a.meeting_date.localeCompare(b.meeting_date)),
    [meetings]
  );

  const monthOptions = useMemo(
    () => buildMonthOptions(activeMeetings, currentMonthWib, TREASURY_START_MONTH),
    [activeMeetings, currentMonthWib]
  );

  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(() => {
    const latest = activeMeetings[activeMeetings.length - 1];
    return latest?.id || '';
  });
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    currentMonthWib >= TREASURY_START_MONTH ? currentMonthWib : TREASURY_START_MONTH
  );

  useEffect(() => {
    if (!selectedMeetingId && activeMeetings.length > 0) {
      setSelectedMeetingId(activeMeetings[activeMeetings.length - 1].id);
    }
  }, [activeMeetings, selectedMeetingId]);

  // Rapel modal state
  const [rapelTarget, setRapelTarget] = useState<{ member: Member; generation: 20 | 21 } | null>(null);
  const [rapelAmount, setRapelAmount] = useState('6000');
  const [rapelMethod, setRapelMethod] = useState<'cash' | 'qris' | 'transfer'>('cash');
  const [rapelNote, setRapelNote] = useState('');

  // Expense form state
  const [expDate, setExpDate] = useState(getWibDateString());
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [expAmount, setExpAmount] = useState('');
  const [expNote, setExpNote] = useState('');
  const [confirmDeleteExpId, setConfirmDeleteExpId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [payRes, expRes] = await Promise.all([
        supabase.from('treasury_payments').select('*').order('paid_at', { ascending: false }),
        supabase.from('treasury_expenses').select('*').order('expense_date', { ascending: false }),
      ]);
      if (payRes.error) throw payRes.error;
      if (expRes.error) throw expRes.error;
      setPayments((payRes.data as TreasuryPayment[]) || []);
      setExpenses((expRes.data as TreasuryExpense[]) || []);
    } catch (err: any) {
      setNotice({ type: 'error', text: 'Gagal memuat data kas: ' + (err?.message || 'Error') });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const paymentByMemberKey = useMemo(() => {
    const map = new Map<string, TreasuryPayment>();
    payments.forEach((p) => map.set(`${p.member_id}|${p.billing_key}`, p));
    return map;
  }, [payments]);

  const summary = useMemo(() => computeTreasurySummary(payments, expenses), [payments, expenses]);

  const activeGen: 20 | 21 = subTab === 'a20' ? 20 : 21;
  const currentBillingKey =
    activeGen === 21
      ? selectedMeetingId
        ? meetingBillingKey(selectedMeetingId)
        : ''
      : monthBillingKey(selectedMonth);

  const allBillingKeysForGen = useMemo(
    () =>
      activeGen === 21
        ? activeMeetings.map((m) => meetingBillingKey(m.id))
        : monthOptions.map((mo) => monthBillingKey(mo)),
    [activeGen, activeMeetings, monthOptions]
  );

  const billingLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    activeMeetings.forEach((m) => map.set(meetingBillingKey(m.id), `${m.meeting_date} (${m.title})`));
    monthOptions.forEach((mo) => map.set(monthBillingKey(mo), `Bulan ${mo}`));
    return map;
  }, [activeMeetings, monthOptions]);

  const rosterForGen = useMemo(
    () =>
      members
        .filter((m) => m.generation === activeGen && m.status === 'active')
        .sort((a, b) => a.class_name.localeCompare(b.class_name) || a.name.localeCompare(b.name)),
    [members, activeGen]
  );

  const classOptions = useMemo(
    () => Array.from(new Set(rosterForGen.map((m) => m.class_name))).sort(),
    [rosterForGen]
  );

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rosterForGen.filter((m) => {
      if (selectedClass !== 'all' && m.class_name !== selectedClass) return false;
      if (q && !m.name.toLowerCase().includes(q) && !m.class_name.toLowerCase().includes(q)) return false;
      if (onlyUnpaid && currentBillingKey && paymentByMemberKey.has(`${m.id}|${currentBillingKey}`)) return false;
      return true;
    });
  }, [rosterForGen, selectedClass, searchQuery, onlyUnpaid, currentBillingKey, paymentByMemberKey]);

  const handleRecordSingle = async (
    member: Member,
    method: TreasuryMethod,
    billingKey: string
  ) => {
    if (!billingKey) return;
    const key = `${member.id}|${billingKey}`;
    setBusyKey(key);
    setNotice(null);
    try {
      const { error } = await supabase.from('treasury_payments').upsert(
        {
          member_id: member.id,
          generation: member.generation === 20 ? 20 : 21,
          billing_key: billingKey,
          amount: method === 'exempt' ? 0 : DUES_AMOUNT,
          method,
          recorded_by: recorderLabel,
          paid_at: new Date().toISOString(),
        },
        { onConflict: 'member_id,billing_key' }
      );
      if (error) throw error;
      sound.playSuccess();
      await loadData();
    } catch (err: any) {
      sound.playError();
      setNotice({ type: 'error', text: 'Gagal mencatat kas: ' + (err?.message || 'Error') });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeletePayment = async (payment: TreasuryPayment) => {
    const key = `${payment.member_id}|${payment.billing_key}`;
    setBusyKey(key);
    setNotice(null);
    try {
      const { error } = await supabase.from('treasury_payments').delete().eq('id', payment.id);
      if (error) throw error;
      sound.playPop();
      await loadData();
    } catch (err: any) {
      sound.playError();
      setNotice({ type: 'error', text: 'Gagal membatalkan catatan: ' + (err?.message || 'Error') });
    } finally {
      setBusyKey(null);
    }
  };

  const rapelPreview = useMemo(() => {
    if (!rapelTarget) return null;
    const keys =
      rapelTarget.generation === 21
        ? activeMeetings.map((m) => meetingBillingKey(m.id))
        : monthOptions.map((mo) => monthBillingKey(mo));
    const arrears = computeMemberArrears(rapelTarget.member.id, keys, paymentByMemberKey, DUES_AMOUNT);
    const amountNum = parseInt(rapelAmount.replace(/\D/g, ''), 10) || 0;
    return {
      arrears,
      ...allocateRapelSlots(amountNum, arrears.unpaidKeys, DUES_AMOUNT),
    };
  }, [rapelTarget, rapelAmount, activeMeetings, monthOptions, paymentByMemberKey]);

  const handleConfirmRapel = async () => {
    if (!rapelTarget || !rapelPreview || rapelPreview.keysToPay.length === 0) return;
    setBusyKey('rapel');
    setNotice(null);
    try {
      const rows = rapelPreview.keysToPay.map((billing_key) => ({
        member_id: rapelTarget.member.id,
        generation: rapelTarget.generation,
        billing_key,
        amount: DUES_AMOUNT,
        method: rapelMethod,
        note: rapelNote.trim() || `Rapel ${rapelPreview.keysToPay.length} slot`,
        recorded_by: recorderLabel,
        paid_at: new Date().toISOString(),
      }));

      const { error } = await supabase
        .from('treasury_payments')
        .upsert(rows, { onConflict: 'member_id,billing_key' });
      if (error) throw error;

      sound.playSuccess();
      const remNote =
        rapelPreview.remainder > 0
          ? ` (kembalian/sisa: ${formatRupiah(rapelPreview.remainder)})`
          : '';
      setNotice({
        type: 'success',
        text: `Rapel ${rapelTarget.member.name} berhasil dicatat (${rapelPreview.keysToPay.length} slot = ${formatRupiah(rapelPreview.allocatedAmount)})${remNote}.`,
      });
      setRapelTarget(null);
      setRapelNote('');
      await loadData();
    } catch (err: any) {
      sound.playError();
      setNotice({ type: 'error', text: 'Gagal menyimpan rapel: ' + (err?.message || 'Error') });
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAmount = parseInt(expAmount.replace(/\D/g, ''), 10) || 0;
    if (!expTitle.trim() || cleanAmount <= 0) {
      sound.playError();
      setNotice({ type: 'error', text: 'Judul pengeluaran dan nominal (> Rp0) wajib diisi.' });
      return;
    }

    setBusyKey('expense');
    setNotice(null);
    try {
      const { error } = await supabase.from('treasury_expenses').insert({
        expense_date: expDate,
        title: expTitle.trim(),
        category: expCategory,
        amount: cleanAmount,
        note: expNote.trim() || null,
        recorded_by: recorderLabel,
      });
      if (error) throw error;
      sound.playSuccess();
      setExpTitle('');
      setExpAmount('');
      setExpNote('');
      setNotice({ type: 'success', text: 'Pengeluaran berhasil dicatat.' });
      await loadData();
    } catch (err: any) {
      sound.playError();
      setNotice({ type: 'error', text: 'Gagal mencatat pengeluaran: ' + (err?.message || 'Error') });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    setBusyKey(id);
    try {
      const { error } = await supabase.from('treasury_expenses').delete().eq('id', id);
      if (error) throw error;
      sound.playPop();
      setConfirmDeleteExpId(null);
      await loadData();
    } catch (err: any) {
      sound.playError();
      setNotice({ type: 'error', text: 'Gagal menghapus pengeluaran: ' + (err?.message || 'Error') });
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportCsv = () => {
    sound.playPop();
    const headers = ['No', 'Nama', 'Kelas', 'Lunas', 'Dispen', 'Belum Bayar', 'Tunggakan (Rp)'];
    const rows = rosterForGen.map((m, idx) => {
      const arr = computeMemberArrears(m.id, allBillingKeysForGen, paymentByMemberKey, DUES_AMOUNT);
      return [
        idx + 1,
        sanitizeCSV(m.name),
        sanitizeCSV(m.class_name),
        arr.paidCount,
        arr.exemptCount,
        arr.unpaidKeys.length,
        arr.owedAmount,
      ].join(';');
    });
    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Kas_EC_SMEGA_A${activeGen}_${currentMonthWib}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyTreasuryWA = async () => {
    sound.playPop();
    const classAgg = new Map<string, { count: number; owed: number }>();
    for (const m of rosterForGen) {
      const arr = computeMemberArrears(m.id, allBillingKeysForGen, paymentByMemberKey, DUES_AMOUNT);
      if (arr.owedAmount > 0) {
        const cur = classAgg.get(m.class_name) || { count: 0, owed: 0 };
        classAgg.set(m.class_name, { count: cur.count + 1, owed: cur.owed + arr.owedAmount });
      }
    }
    const unpaidByClass = Array.from(classAgg.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([className, val]) => ({ className, ...val }));

    const text = buildTreasurySummaryWA({
      label: 'Kas Gabungan (A20 & A21)',
      incomeA21: summary.incomeA21,
      incomeA20: summary.incomeA20,
      totalIncome: summary.totalIncome,
      totalExpense: summary.totalExpense,
      balance: summary.balance,
      arrearsLabel: activeGen === 21 ? 'Tunggakan A21' : 'Tunggakan A20',
      unpaidByClass,
    });
    const ok = await copyTextToClipboard(text);
    if (ok) {
      sound.playSuccess();
      setNotice({ type: 'success', text: 'Laporan kas siap diteruskan ke WhatsApp (1x salin)!' });
    }
  };

  const handleCopyReminderWA = async (member: Member, unpaidCount: number, owedAmount: number) => {
    sound.playPop();
    const ok = await copyTextToClipboard(
      buildPersonalTreasuryReminderWA(member, unpaidCount, owedAmount)
    );
    if (ok) {
      sound.playSuccess();
      setNotice({ type: 'success', text: `Pengingat kas untuk ${member.name} berhasil disalin!` });
    }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header & Summary Strip */}
      <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-teal-700 to-slate-900 text-white border-2 border-teal-900 shadow-[0_6px_0_0_#134e4a] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-500/30 border border-teal-300/40 text-[10px] font-black uppercase tracking-wider text-teal-100 mb-1">
              <Wallet className="w-3 h-3" />
              <span>Brankas Bendahara 2027</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight">
              Kas Anggota &amp; Buku Kas Umum
            </h2>
            <p className="text-xs font-bold text-teal-100/90">
              A21: {formatRupiah(DUES_AMOUNT)}/pertemuan aktif • A20: {formatRupiah(DUES_AMOUNT)}/bulan
            </p>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-2xl bg-white/10 border border-white/15">
            <span className="text-[10px] font-black uppercase text-teal-200 block">Total Pemasukan</span>
            <span className="text-lg font-black font-mono">{formatRupiah(summary.totalIncome)}</span>
            <span className="text-[10px] font-bold text-teal-200 block">
              {summary.paidCount} bayar • {summary.exemptCount} dispen
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-white/10 border border-white/15">
            <span className="text-[10px] font-black uppercase text-rose-200 block">Total Pengeluaran</span>
            <span className="text-lg font-black font-mono">{formatRupiah(summary.totalExpense)}</span>
            <span className="text-[10px] font-bold text-rose-200 block">{expenses.length} transaksi</span>
          </div>
          <div className="p-3.5 rounded-2xl bg-emerald-500/25 border border-emerald-300/40">
            <span className="text-[10px] font-black uppercase text-emerald-100 block">Saldo Real-Time</span>
            <span className="text-xl font-black font-mono text-emerald-200">
              {formatRupiah(summary.balance)}
            </span>
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-slate-100 border border-slate-200">
        {([
          { id: 'a21', label: 'A21 / Pertemuan' },
          { id: 'a20', label: 'A20 / Bulan' },
          { id: 'ledger', label: 'Pengeluaran' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              sound.playPop();
              setSubTab(tab.id);
              setSelectedClass('all');
            }}
            className={`py-2 px-2 rounded-xl text-xs font-black transition-colors cursor-pointer ${
              subTab === tab.id ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-600 hover:bg-white/70'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {notice && (
        <div
          className={`p-3 rounded-2xl border-2 text-xs font-bold flex items-center justify-between gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {subTab === 'ledger' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleAddExpense}
            className="bg-white rounded-3xl border-2 border-slate-200 p-5 space-y-3"
          >
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-teal-600" />
              <span>Catat Pengeluaran Baru</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs font-bold"
                required
              />
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs font-bold bg-white"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input
                type="text"
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder="Keperluan (misal: Fotokopi modul speaking)..."
                className="px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs font-bold"
                required
              />
              <input
                type="number"
                min={1}
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="Nominal Rupiah (misal: 15000)"
                className="px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs font-bold"
                required
              />
            </div>
            <input
              type="text"
              value={expNote}
              onChange={(e) => setExpNote(e.target.value)}
              placeholder="Catatan tambahan / toko (opsional)..."
              className="w-full px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs font-bold"
            />
            <TactileButton
              type="submit"
              variant="brand"
              size="sm"
              disabled={busyKey === 'expense'}
            >
              <Plus className="w-4 h-4" />
              <span>{busyKey === 'expense' ? 'Menyimpan...' : 'Simpan Pengeluaran'}</span>
            </TactileButton>
          </form>

          <div className="space-y-2">
            {expenses.length === 0 ? (
              <div className="p-8 text-center bg-white rounded-3xl border-2 border-dashed border-slate-300 text-xs font-bold text-slate-500">
                Belum ada catatan pengeluaran.
              </div>
            ) : (
              expenses.map((exp) => (
                <div
                  key={exp.id}
                  className="bg-white rounded-2xl border-2 border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-black text-sm text-slate-900">{exp.title}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-black">
                        {exp.category}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-slate-500">
                      {exp.expense_date}{exp.note ? ` • ${exp.note}` : ''} • Oleh {exp.recorded_by}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-black font-mono text-sm text-rose-700">
                      -{formatRupiah(exp.amount)}
                    </span>
                    {confirmDeleteExpId === exp.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDeleteExpense(exp.id)}
                          disabled={busyKey === exp.id}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black cursor-pointer"
                        >
                          Ya, Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteExpId(null)}
                          className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-black cursor-pointer"
                        >
                          Batal
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteExpId(exp.id)}
                        className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                        title="Hapus pengeluaran"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Controls */}
          <div className="bg-white rounded-3xl border-2 border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {activeGen === 21 ? (
                <select
                  value={selectedMeetingId}
                  onChange={(e) => setSelectedMeetingId(e.target.value)}
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border-2 border-slate-200 text-xs font-black bg-white"
                >
                  {activeMeetings.length === 0 ? (
                    <option value="">Belum ada pertemuan mulai Jan 2027</option>
                  ) : (
                    activeMeetings.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.meeting_date} — {m.title}
                      </option>
                    ))
                  )}
                </select>
              ) : (
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border-2 border-slate-200 text-xs font-black bg-white"
                >
                  {monthOptions.map((mo) => (
                    <option key={mo} value={mo}>Bulan {mo}</option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={handleCopyTreasuryWA}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Laporan WA</span>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV Kas</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama / kelas..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border-2 border-slate-200 text-xs font-bold"
                />
              </div>

              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="px-3 py-2 rounded-xl border-2 border-slate-200 text-xs font-bold bg-white"
              >
                <option value="all">Semua Kelas</option>
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>{cls}</option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyUnpaid}
                  onChange={(e) => setOnlyUnpaid(e.target.checked)}
                  className="w-4 h-4 rounded text-teal-600"
                />
                <span>Belum Lunas</span>
              </label>
            </div>
          </div>

          {/* Roster Rows */}
          <div className="space-y-2">
            {filteredRoster.length === 0 ? (
              <div className="p-8 text-center bg-white rounded-3xl border-2 border-dashed border-slate-300 text-xs font-bold text-slate-500">
                Tidak ada data yang cocok dengan filter.
              </div>
            ) : (
              filteredRoster.map((member) => {
                const currentPayment = currentBillingKey
                  ? paymentByMemberKey.get(`${member.id}|${currentBillingKey}`)
                  : undefined;
                const arrears = computeMemberArrears(
                  member.id,
                  allBillingKeysForGen,
                  paymentByMemberKey,
                  DUES_AMOUNT
                );
                const rowBusy = busyKey === `${member.id}|${currentBillingKey}`;

                return (
                  <div
                    key={member.id}
                    className="bg-white rounded-2xl border-2 border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-black text-sm text-slate-900">{member.name}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-black">
                          {member.class_name}
                        </span>
                        {currentPayment ? (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-black ${
                              currentPayment.method === 'exempt'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {currentPayment.method === 'exempt'
                              ? 'Dispen'
                              : `Lunas • ${METHOD_LABELS[currentPayment.method]}`}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-black">
                            Belum Bayar
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-bold text-slate-500 mt-0.5">
                        Lunas: {arrears.paidCount}/{allBillingKeysForGen.length}
                        {arrears.exemptCount > 0 ? ` • Dispen: ${arrears.exemptCount}` : ''}
                        {' • '}
                        <span className={arrears.owedAmount > 0 ? 'text-rose-600 font-black' : 'text-emerald-700 font-black'}>
                          {arrears.owedAmount > 0 ? `Kurang ${formatRupiah(arrears.owedAmount)}` : 'Aman'}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {currentPayment ? (
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => handleDeletePayment(currentPayment)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 text-[11px] font-black cursor-pointer disabled:opacity-50"
                        >
                          Batal
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={rowBusy || !currentBillingKey}
                            onClick={() => handleRecordSingle(member, 'cash', currentBillingKey)}
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3 h-3" />
                            <span>Tunai</span>
                          </button>
                          <button
                            type="button"
                            disabled={rowBusy || !currentBillingKey}
                            onClick={() => handleRecordSingle(member, 'qris', currentBillingKey)}
                            className="px-2.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                          >
                            QRIS
                          </button>
                          <button
                            type="button"
                            disabled={rowBusy || !currentBillingKey}
                            onClick={() => handleRecordSingle(member, 'exempt', currentBillingKey)}
                            className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[11px] font-black cursor-pointer disabled:opacity-50"
                          >
                            Dispen
                          </button>
                        </>
                      )}

                      {arrears.owedAmount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleCopyReminderWA(member, arrears.unpaidKeys.length, arrears.owedAmount)}
                          className="px-2 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                          title="Salin pengingat kas sopan ke WhatsApp"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>WA</span>
                        </button>
                      )}

                      {arrears.unpaidKeys.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            sound.playPop();
                            setRapelTarget({ member, generation: activeGen });
                            setRapelAmount(String(Math.min(3, arrears.unpaidKeys.length) * DUES_AMOUNT));
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Coins className="w-3 h-3" />
                          <span>Rapel</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Rapel Modal */}
      {rapelTarget && rapelPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-3xl border-2 border-teal-500 shadow-[0_8px_0_0_#0f766e] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base text-slate-900">
                Bayar Rapel — {rapelTarget.member.name}
              </h3>
              <button
                type="button"
                onClick={() => setRapelTarget(null)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step={2000}
                min={2000}
                value={rapelAmount}
                onChange={(e) => setRapelAmount(e.target.value)}
                className="px-3.5 py-2 rounded-xl border-2 border-slate-200 text-sm font-black"
              />
              <select
                value={rapelMethod}
                onChange={(e) => setRapelMethod(e.target.value as 'cash' | 'qris' | 'transfer')}
                className="px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs font-black bg-white"
              >
                <option value="cash">Tunai</option>
                <option value="qris">QRIS</option>
                <option value="transfer">Transfer</option>
              </select>
            </div>

            <input
              type="text"
              value={rapelNote}
              onChange={(e) => setRapelNote(e.target.value)}
              placeholder="Catatan (opsional)..."
              className="w-full px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs font-bold"
            />

            <div className="p-3 rounded-2xl bg-teal-50 border border-teal-200 text-xs font-bold text-teal-950 space-y-1">
              <div>
                Melunasi <strong>{rapelPreview.keysToPay.length}</strong> slot ={' '}
                <strong>{formatRupiah(rapelPreview.allocatedAmount)}</strong>
                {rapelPreview.remainder > 0 && (
                  <span className="text-amber-700"> (sisa {formatRupiah(rapelPreview.remainder)})</span>
                )}
              </div>
              <ul className="list-disc list-inside text-[11px] text-teal-800 max-h-28 overflow-y-auto">
                {rapelPreview.keysToPay.map((k) => (
                  <li key={k}>{billingLabelMap.get(k) || k}</li>
                ))}
              </ul>
            </div>

            <TactileButton
              type="button"
              variant="brand"
              size="md"
              disabled={busyKey === 'rapel' || rapelPreview.keysToPay.length === 0}
              onClick={handleConfirmRapel}
              className="w-full"
            >
              <span>{busyKey === 'rapel' ? 'Menyimpan...' : 'Simpan Pembayaran Rapel'}</span>
            </TactileButton>
          </div>
        </div>
      )}
    </div>
  );
};
