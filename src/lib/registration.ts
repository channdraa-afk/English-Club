import { safeStorage } from './storage';

export const OTHER_CLASS_OPTION = 'Lainnya';

export const SMEGA_CLASSES = [
  'X AKL 1', 'X AKL 2', 'X AKL 3',
  'X KDS',
  'X KLN',
  'X MPLB 1', 'X MPLB 2', 'X MPLB 3',
  'X PM 1', 'X PM 2',
  'X PPLG 1', 'X PPLG 2',
  'X TJKT 1', 'X TJKT 2',
  'XI AK 1', 'XI AK 2', 'XI AK 3',
  'XI BD',
  'XI BR',
  'XI KLN',
  'XI MP 1', 'XI MP 2', 'XI MP 3',
  'XI RPL 1', 'XI RPL 2',
  OTHER_CLASS_OPTION,
] as const;

const LAST_REG_KEY = 'ec_last_registration_time';
const COOLDOWN_MS = 60 * 1000;

/**
 * Validates, rate-limits (60s via safeStorage), and submits a new member registration.
 */
export async function submitMemberRegistration(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: { from: (table: string) => any },
  payload: { fullName: string; className: string; whatsapp: string; reason: string }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const fullName = payload.fullName.trim();
  const className = payload.className.trim().toUpperCase();
  const whatsapp = payload.whatsapp.trim();
  const reason = payload.reason.trim();

  if (!fullName || !className || !whatsapp || !reason) {
    return { ok: false, error: 'Semua kolom wajib diisi yaa!' };
  }

  const lastSubTime = parseInt(safeStorage.get(LAST_REG_KEY) || '0', 10);
  const now = Date.now();
  if (now - lastSubTime < COOLDOWN_MS) {
    const remainingSec = Math.ceil((COOLDOWN_MS - (now - lastSubTime)) / 1000);
    return {
      ok: false,
      error: `Mohon tunggu ${remainingSec} detik sebelum mengirim pendaftaran lagi yaa!`,
    };
  }

  const { error } = await client.from('registrations').insert({
    full_name: fullName,
    class_name: className,
    whatsapp_number: whatsapp,
    reason,
    status: 'pending',
  });

  if (error) {
    return {
      ok: false,
      error: error.message || 'Gagal mengirim pendaftaran. Cek koneksi internetmu.',
    };
  }

  safeStorage.set(LAST_REG_KEY, String(Date.now()));
  return { ok: true };
}
