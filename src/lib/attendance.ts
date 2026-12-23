import { Attendance, AttendanceType } from '../types/database';

/**
 * Resolves the canonical attendance status from either the explicit `attendance_type`
 * column or legacy `critique === 'IZIN_SURAT_FISIK'` markers.
 */
export function resolveAttendanceType(
  att?: Pick<Attendance, 'attendance_type' | 'critique'> | null
): AttendanceType {
  if (!att) return 'present';
  if (att.attendance_type === 'permit' || att.critique === 'IZIN_SURAT_FISIK') return 'permit';
  if (att.attendance_type === 'half_permit') return 'half_permit';
  return 'present';
}

const SYSTEM_PERMIT_NOTE = 'Izin Resmi (Menyerahkan Surat Fisik)';
const SYSTEM_PRESENT_NOTE = 'Ditandai hadir manual oleh Pengurus';

/**
 * Builds DB fields for creating/updating attendance while preserving genuine student feedback.
 */
export function buildAttendanceFields(
  status: AttendanceType,
  existing?: Pick<Attendance, 'feedback_rating' | 'critique' | 'next_agenda_suggestion' | 'is_anonymous'> | null
) {
  const realCritique =
    existing?.critique &&
    existing.critique !== 'IZIN_SURAT_FISIK' &&
    existing.critique !== 'IZIN_ONLINE'
      ? existing.critique
      : null;
  const realSuggestion =
    existing?.next_agenda_suggestion &&
    existing.next_agenda_suggestion !== SYSTEM_PERMIT_NOTE &&
    existing.next_agenda_suggestion !== SYSTEM_PRESENT_NOTE
      ? existing.next_agenda_suggestion
      : null;

  return {
    attendance_type: status,
    feedback_rating: (existing?.feedback_rating ||
      (status === 'present' && !existing ? 'super_fun' : 'okay')) as Attendance['feedback_rating'],
    critique: status === 'permit' ? realCritique || 'IZIN_SURAT_FISIK' : realCritique,
    next_agenda_suggestion:
      status === 'permit'
        ? realSuggestion || SYSTEM_PERMIT_NOTE
        : realSuggestion || (status === 'present' && !existing ? SYSTEM_PRESENT_NOTE : null),
    is_anonymous: existing?.is_anonymous ?? false,
  };
}

/**
 * Applies an optimistic status change while preserving student feedback fields in UI state.
 */
export function applyOptimisticAttendance(
  prev: Attendance[],
  meetingId: string,
  memberId: string,
  status: AttendanceType | 'absent'
): Attendance[] {
  const existing = prev.find((a) => a.meeting_id === meetingId && a.member_id === memberId);
  const filtered = prev.filter((a) => !(a.meeting_id === meetingId && a.member_id === memberId));
  if (status === 'absent') return filtered;

  const fields = buildAttendanceFields(status, existing);
  const nextRecord: Attendance = {
    id: existing?.id || `opt_${Date.now()}_${memberId}`,
    meeting_id: meetingId,
    member_id: memberId,
    submitted_at: existing?.submitted_at || new Date().toISOString(),
    attendance_type: fields.attendance_type,
    feedback_rating: fields.feedback_rating,
    critique: fields.critique ?? undefined,
    next_agenda_suggestion: fields.next_agenda_suggestion ?? undefined,
    is_anonymous: fields.is_anonymous,
  };
  return [nextRecord, ...filtered];
}

/**
 * Persists an attendance status change via UPDATE-in-place when a record exists
 * (preserving student feedback and `submitted_at`), or DELETE when marked absent.
 */
export async function saveAttendanceStatus(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: { from: (table: string) => any },
  params: {
    meetingId: string;
    memberId: string;
    status: AttendanceType | 'absent';
    existing?: Attendance | null;
  }
): Promise<void> {
  const { meetingId, memberId, status, existing } = params;
  if (status === 'absent') {
    const { error } = await client
      .from('attendances')
      .delete()
      .eq('meeting_id', meetingId)
      .eq('member_id', memberId);
    if (error) throw error;
    return;
  }

  const fields = buildAttendanceFields(status, existing);
  if (existing) {
    const { data: updated, error: updErr } = await client
      .from('attendances')
      .update(fields)
      .eq('meeting_id', meetingId)
      .eq('member_id', memberId)
      .select('id');
    if (updErr) throw updErr;
    if (updated && updated.length > 0) return;
  }

  const { error: insErr } = await client.from('attendances').insert({
    meeting_id: meetingId,
    member_id: memberId,
    submitted_at: existing?.submitted_at || new Date().toISOString(),
    ...fields,
  });
  if (insErr) throw insErr;
}

/**
 * Computes P1, P2, S, I, A checkmark cells for Word monthly attendance reports (Opsi B: half_permit = present).
 */
export function computeWordAttendanceMarks(
  att1: Pick<Attendance, 'attendance_type' | 'critique'> | undefined,
  att2: Pick<Attendance, 'attendance_type' | 'critique'> | undefined,
  hasM1Selected: boolean,
  hasM2Selected: boolean
) {
  const t1 = hasM1Selected && att1 ? resolveAttendanceType(att1) : null;
  const t2 = hasM2Selected && att2 ? resolveAttendanceType(att2) : null;
  const p1 = hasM1Selected ? (t1 === 'present' || t1 === 'half_permit' ? '✓' : '') : '✓';
  const p2 = hasM2Selected ? (t2 === 'present' || t2 === 'half_permit' ? '✓' : '') : '✓';
  const hasPermit = (hasM1Selected && t1 === 'permit') || (hasM2Selected && t2 === 'permit');
  const hasAlpha = (hasM1Selected && t1 === null) || (hasM2Selected && t2 === null);
  return {
    p1,
    p2,
    s: '',
    i: hasPermit ? '✓' : '',
    a: hasAlpha ? '✓' : '',
  };
}
