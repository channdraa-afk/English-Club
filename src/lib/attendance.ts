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
