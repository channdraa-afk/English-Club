import { Member, Meeting } from '../types/database';
import { formatRupiah } from './treasury';

function formatMeetingDate(meeting?: Pick<Meeting, 'meeting_date'> | null): string {
  if (!meeting?.meeting_date) return 'Hari Ini';
  return new Date(`${meeting.meeting_date}T00:00:00+07:00`).toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Copies text via Clipboard API with a DOM fallback for restricted mobile browsers.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function buildHolidayWA(meeting?: Pick<Meeting, 'title' | 'meeting_date' | 'holiday_reason'> | null): string {
  const title = meeting?.title || 'Sesi Pertemuan English Club';
  const reason = meeting?.holiday_reason || 'Libur Kegiatan / Ujian Sekolah';
  return [
    '*PEMBERITAHUAN LIBUR — ENGLISH CLUB SMEGA*',
    `Sesi: ${title} (${formatMeetingDate(meeting)})`,
    `Keterangan: Sesi resmi diliburkan (${reason}).`,
    '',
    'Seluruh adik kelas Angkatan 21 tercatat LIBUR (0 Alpa). Selamat beristirahat!',
  ].join('\n');
}

export function buildAbsentListWA(
  meeting: Pick<Meeting, 'title' | 'meeting_date'> | null,
  absentMembers: Pick<Member, 'name' | 'class_name'>[]
): string {
  const title = meeting?.title || 'Sesi Pertemuan English Club';
  const lines = [
    '*DAFTAR SISWA BELUM HADIR / ALPA — ENGLISH CLUB SMEGA*',
    `Sesi: ${title} (${formatMeetingDate(meeting)})`,
    `Total Alpa: ${absentMembers.length} Siswa`,
    '',
    'Berikut adik kelas Angkatan 21 yang tercatat *Tanpa Keterangan*:',
    ...absentMembers.map((st, idx) => `${idx + 1}. ${st.name} — *${st.class_name}*`),
    '',
    '*Perhatian:* Jika sakit/izin, segera ajukan *Izin Online (foto surat)* di web atau serahkan surat izin fisik ke Sekretaris/Kakak Kelas. Terima kasih!',
  ];
  return lines.join('\n');
}

export function buildSessionSummaryWA(params: {
  meeting: Pick<Meeting, 'title' | 'meeting_date'> | null;
  totalStudents: number;
  presentCount: number;
  halfPermitCount: number;
  permitCount: number;
  absentMembers: Pick<Member, 'name' | 'class_name'>[];
}): string {
  const { meeting, totalStudents, presentCount, halfPermitCount, permitCount, absentMembers } = params;
  const fullPresent = Math.max(0, presentCount - halfPermitCount);
  const effectivePct =
    totalStudents > 0 ? Math.round(((presentCount + permitCount) / totalStudents) * 100) : 0;

  const lines = [
    '*LAPORAN KEHADIRAN A21 — ENGLISH CLUB SMEGA*',
    `Sesi: ${meeting?.title || 'Sesi Pertemuan English Club'}`,
    `Tanggal: ${formatMeetingDate(meeting)}`,
    '',
    `Total Anggota: ${totalStudents} siswa`,
    `- Hadir Penuh: ${fullPresent}`,
    `- Hadir Setengah (H½): ${halfPermitCount}`,
    `- Izin Resmi: ${permitCount}`,
    `- Tanpa Keterangan: ${absentMembers.length}`,
    `Partisipasi Efektif: *${effectivePct}%*`,
  ];

  if (absentMembers.length > 0) {
    lines.push('', '*Belum Hadir / Alpa:*');
    absentMembers.forEach((m, i) => lines.push(`${i + 1}. ${m.name} (${m.class_name})`));
  } else {
    lines.push('', 'Seluruh anggota tercatat Hadir atau Izin resmi!');
  }

  return lines.join('\n');
}

export function buildTreasurySummaryWA(params: {
  label: string;
  totalIncome: number;
  incomeA21?: number;
  incomeA20?: number;
  totalExpense: number;
  balance: number;
  arrearsLabel?: string;
  unpaidByClass: { className: string; count: number; owed: number }[];
}): string {
  const { label, totalIncome, incomeA21, incomeA20, totalExpense, balance, arrearsLabel, unpaidByClass } = params;
  const lines = [
    '*LAPORAN KAS — ENGLISH CLUB SMEGA*',
    `Cakupan: ${label}`,
    '',
  ];

  if (incomeA21 !== undefined && incomeA20 !== undefined) {
    lines.push(`- Pemasukan A21: ${formatRupiah(incomeA21)}`);
    lines.push(`- Pemasukan A20: ${formatRupiah(incomeA20)}`);
  }

  lines.push(
    `- Total Pemasukan: ${formatRupiah(totalIncome)}`,
    `- Total Pengeluaran: ${formatRupiah(totalExpense)}`,
    `- *Saldo Kas Saat Ini: ${formatRupiah(balance)}*`
  );

  if (unpaidByClass.length > 0) {
    const header = arrearsLabel ? `*Ringkasan ${arrearsLabel} per Kelas:*` : '*Ringkasan Tunggakan per Kelas:*';
    lines.push('', header);
    for (const c of unpaidByClass) {
      lines.push(`- ${c.className}: ${c.count} anak (${formatRupiah(c.owed)})`);
    }
  } else {
    lines.push('', 'Seluruh iuran pada cakupan ini sudah lunas!');
  }

  return lines.join('\n');
}

export function buildPersonalTreasuryReminderWA(
  member: Pick<Member, 'name' | 'class_name'>,
  unpaidCount: number,
  owedAmount: number
): string {
  return [
    `Halo *${member.name}* (${member.class_name}),`,
    `Pengingat santai dari Bendahara English Club SMEGA nih: saat ini masih ada *${unpaidCount}* iuran kas yang belum tercatat (${formatRupiah(owedAmount)}).`,
    'Bisa dibayarkan saat pertemuan berikutnya (tunai/QRIS) atau konfirmasi langsung ke Bendahara ya. Terima kasih banyak!',
  ].join('\n');
}
