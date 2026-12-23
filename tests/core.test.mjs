import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function loadTsModule(relPath) {
  const result = buildSync({
    entryPoints: [path.join(rootDir, relPath)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  });
  const encoded = Buffer.from(result.outputFiles[0].text, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${encoded}`);
}

const schedule = await loadTsModule('src/lib/schedule.ts');
const attendance = await loadTsModule('src/lib/attendance.ts');
const registration = await loadTsModule('src/lib/registration.ts');
const csv = await loadTsModule('src/lib/csv.ts');
const leave = await loadTsModule('src/lib/leave.ts');
const treasury = await loadTsModule('src/lib/treasury.ts');
const whatsapp = await loadTsModule('src/lib/whatsapp.ts');

describe('schedule.ts', () => {
  it('resolves target Wednesday before and after 18:00 WIB', () => {
    // 2026-11-18 is Wednesday. 16:00 WIB = 09:00Z, 19:00 WIB = 12:00Z
    const wedBeforeCutoff = schedule.getTargetWednesdayDate(new Date('2026-11-18T09:00:00Z'));
    assert.equal(wedBeforeCutoff.dateStr, '2026-11-18');
    assert.equal(wedBeforeCutoff.isToday, true);
    assert.equal(wedBeforeCutoff.daysUntilWednesday, 0);

    const wedAfterCutoff = schedule.getTargetWednesdayDate(new Date('2026-11-18T12:00:00Z'));
    assert.equal(wedAfterCutoff.dateStr, '2026-11-25');
    assert.equal(wedAfterCutoff.isToday, false);
    assert.equal(wedAfterCutoff.daysUntilWednesday, 7);

    // Monday 2026-11-16 10:00 WIB = 03:00Z -> Wednesday +2 days
    const mon = schedule.getTargetWednesdayDate(new Date('2026-11-16T03:00:00Z'));
    assert.equal(mon.dateStr, '2026-11-18');
    assert.equal(mon.daysUntilWednesday, 2);
  });

  it('formats WIB date and month without UTC midnight rollback', () => {
    // 2026-12-31T18:30:00Z = 2027-01-01 01:30 WIB (UTC is still 2026-12, WIB is already 2027-01)
    const earlyNewYearWib = new Date('2026-12-31T18:30:00Z');
    assert.equal(schedule.getWibDateString(earlyNewYearWib), '2027-01-01');
    assert.equal(schedule.getWibMonthString(earlyNewYearWib), '2027-01');
  });

  it('respects holiday lock even with manual bypass enabled', () => {
    const holidayStatus = schedule.getScheduleStatus(
      { id: 'm1', title: 'Libur', meeting_date: '2026-11-18', token: 'X', is_active: true, is_holiday: true, holiday_reason: 'PJJ' },
      true
    );
    assert.equal(holidayStatus.isActive, false);
    assert.equal(holidayStatus.isHoliday, true);

    const bypassStatus = schedule.getScheduleStatus(
      { id: 'm2', title: 'Aktif', meeting_date: '2026-11-18', token: 'X', is_active: true, is_holiday: false },
      true
    );
    assert.equal(bypassStatus.isActive, true);
    assert.equal(bypassStatus.isManualBypass, true);
  });
});

describe('attendance.ts', () => {
  it('resolves canonical attendance types and Word P1/P2/I/A marks under Opsi B', () => {
    assert.equal(attendance.resolveAttendanceType({ attendance_type: 'half_permit' }), 'half_permit');
    assert.equal(attendance.resolveAttendanceType({ critique: 'IZIN_SURAT_FISIK' }), 'permit');

    assert.deepEqual(
      attendance.computeWordAttendanceMarks({ attendance_type: 'half_permit' }, { attendance_type: 'present' }, true, true),
      { p1: '✓', p2: '✓', s: '', i: '', a: '' }
    );
    assert.deepEqual(
      attendance.computeWordAttendanceMarks({ attendance_type: 'permit' }, undefined, true, true),
      { p1: '', p2: '', s: '', i: '✓', a: '✓' }
    );
  });

  it('updates status in place without erasing student feedback', async () => {
    const existing = {
      id: 'a1',
      meeting_id: 'm1',
      member_id: 'u1',
      submitted_at: '2026-11-18T09:00:00Z',
      attendance_type: 'present',
      feedback_rating: 'super_fun',
      critique: 'Game seru banget!',
      next_agenda_suggestion: 'Storytelling',
      is_anonymous: true,
    };

    let updatedWith = null;
    let deleteCalled = false;
    await attendance.saveAttendanceStatus(
      {
        from: () => ({
          update: (vals) => {
            updatedWith = vals;
            return { eq: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 'a1' }], error: null }) }) }) };
          },
          delete: () => {
            deleteCalled = true;
            return { eq: () => ({ eq: async () => ({ error: null }) }) };
          },
        }),
      },
      { meetingId: 'm1', memberId: 'u1', status: 'half_permit', existing }
    );

    assert.equal(deleteCalled, false);
    assert.equal(updatedWith.attendance_type, 'half_permit');
    assert.equal(updatedWith.critique, 'Game seru banget!');
    assert.equal(updatedWith.next_agenda_suggestion, 'Storytelling');
  });
});

describe('registration.ts', () => {
  it('includes real SMEGA classes and enforces validation + cooldown', async () => {
    assert.ok(registration.SMEGA_CLASSES.includes('X TJKT 1'));
    assert.ok(registration.SMEGA_CLASSES.includes('X KDS'));
    assert.ok(!registration.SMEGA_CLASSES.includes('X Kuliner 1'));

    const missing = await registration.submitMemberRegistration({ from: () => ({}) }, {
      fullName: ' ',
      className: 'X PPLG 1',
      whatsapp: '0812',
      reason: 'Join',
    });
    assert.equal(missing.ok, false);

    // Mock localStorage on globalThis.window to test cooldown end-to-end
    const store = new Map();
    const prevWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    try {
      let insertedClass = '';
      const first = await registration.submitMemberRegistration(
        { from: () => ({ insert: async (r) => ((insertedClass = r.class_name), { error: null }) }) },
        { fullName: 'Ani', className: ' x tjkt 2 ', whatsapp: '081234', reason: 'Belajar speaking' }
      );
      assert.deepEqual(first, { ok: true });
      assert.equal(insertedClass, 'X TJKT 2');

      const blocked = await registration.submitMemberRegistration(
        { from: () => ({ insert: async () => ({ error: null }) }) },
        { fullName: 'Ani', className: 'X TJKT 2', whatsapp: '081234', reason: 'Coba lagi' }
      );
      assert.equal(blocked.ok, false);
      assert.match(blocked.error, /detik/i);
    } finally {
      globalThis.window = prevWindow;
    }
  });
});

describe('csv.ts', () => {
  it('escapes quotes and neutralizes spreadsheet formula payloads', () => {
    assert.equal(csv.sanitizeCSV('=CMD()'), `"'=CMD()"`);
    assert.equal(csv.sanitizeCSV('+1+1'), `"'+1+1"`);
    assert.equal(csv.sanitizeCSV('-2+3'), `"'-2+3"`);
    assert.equal(csv.sanitizeCSV('@SUM(A1)'), `"'@SUM(A1)"`);
    assert.equal(csv.sanitizeCSV('Budi "Cool"'), `"Budi ""Cool"""`);
    assert.equal(csv.sanitizeCSV(null), '""');
  });
});

describe('leave.ts', () => {
  it('enforces download-before-approve and 7-day expiration checks', () => {
    assert.equal(leave.canApproveLeave({ status: 'pending', downloaded_at: null }), false);
    assert.equal(leave.canApproveLeave({ status: 'pending', downloaded_at: '2027-01-01T08:00:00Z' }), true);
    assert.equal(leave.canApproveLeave({ status: 'approved', downloaded_at: '2027-01-01T08:00:00Z' }), false);

    const now = new Date('2027-01-10T00:00:00Z').getTime();
    assert.equal(leave.isPhotoExpired('2027-01-09T23:59:59Z', now), true);
    assert.equal(leave.isPhotoExpired('2027-01-10T00:00:01Z', now), false);
    assert.equal(leave.isPhotoExpired(null, now), false);

    const uuidRegex = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/;
    const p = leave.buildLeavePhotoPath(
      '11111111-1111-1111-1111-111111111111',
      '22222222-2222-2222-2222-222222222222',
      'JPG'
    );
    assert.match(p, uuidRegex);
  });

  it('removes both expired and replaced permit photos via Storage and RPC', async () => {
    let removedPaths = [];
    let rpcPayload = null;
    const result = await leave.cleanupExpiredLeavePhotos(
      {
        storage: {
          from: () => ({
            remove: async (paths) => ((removedPaths = paths), { error: null }),
          }),
        },
        rpc: async (_fn, payload) => ((rpcPayload = payload), { error: null }),
      },
      [
        {
          id: 'r1',
          meeting_id: 'm1',
          member_id: 'u1',
          reason_type: 'sakit',
          status: 'approved',
          photo_path: 'm1/old-exp.jpg',
          photo_expires_at: '2027-01-01T00:00:00Z',
          created_at: '2026-12-20T00:00:00Z',
        },
        {
          id: 'r2',
          meeting_id: 'm1',
          member_id: 'u2',
          reason_type: 'izin',
          status: 'pending',
          photo_path: 'm1/active.jpg',
          replaced_photo_paths: ['m1/rejected-1.jpg'],
          photo_expires_at: null,
          created_at: '2027-01-09T00:00:00Z',
        },
      ],
      new Date('2027-01-10T00:00:00Z').getTime()
    );
    assert.deepEqual(removedPaths, ['m1/old-exp.jpg', 'm1/rejected-1.jpg']);
    assert.deepEqual(rpcPayload, { p_request_ids: ['r1'], p_replaced_ids: ['r2'] });
    assert.deepEqual(result, { expiredIds: ['r1'], replacedIds: ['r2'] });
  });
});

describe('treasury.ts', () => {
  it('formats Rupiah, allocates rapel slots, and excludes exempt from income', () => {
    assert.equal(treasury.formatRupiah(2000), 'Rp2.000');
    assert.equal(treasury.formatRupiah(150000), 'Rp150.000');
    assert.equal(treasury.formatRupiah(-4000), '-Rp4.000');

    const rapel = treasury.allocateRapelSlots(7000, ['meeting:a', 'meeting:b', 'meeting:c', 'meeting:d'], 2000);
    assert.deepEqual(rapel, {
      keysToPay: ['meeting:a', 'meeting:b', 'meeting:c'],
      allocatedAmount: 6000,
      remainder: 1000,
    });

    const sum = treasury.computeTreasurySummary(
      [
        { amount: 2000, method: 'cash', generation: 21 },
        { amount: 2000, method: 'qris', generation: 20 },
        { amount: 2000, method: 'exempt', generation: 21 }, // dispensation must never count as cash income
      ],
      [{ amount: 1500 }]
    );
    assert.deepEqual(sum, {
      totalIncome: 4000,
      incomeA21: 2000,
      incomeA20: 2000,
      totalExpense: 1500,
      balance: 2500,
      paidCount: 2,
      exemptCount: 1,
    });

    assert.deepEqual(
      treasury.buildMonthOptions(
        [
          { id: 'old', title: '2026', meeting_date: '2026-11-18', token: 'X', is_active: false },
          { id: 'new', title: '2027', meeting_date: '2027-01-06', token: 'X', is_active: false },
          { id: 'feb', title: '2027', meeting_date: '2027-02-03', token: 'X', is_active: false },
        ],
        '2026-12'
      ),
      ['2027-01', '2027-02']
    );

    const pMap = new Map([
      ['u1|month:2027-01', { id: 'p1', member_id: 'u1', generation: 20, billing_key: 'month:2027-01', amount: 2000, method: 'cash', recorded_by: 'B', paid_at: '' }],
      ['u1|month:2027-02', { id: 'p2', member_id: 'u1', generation: 20, billing_key: 'month:2027-02', amount: 0, method: 'exempt', recorded_by: 'B', paid_at: '' }],
    ]);
    assert.deepEqual(
      treasury.computeMemberArrears('u1', ['month:2027-01', 'month:2027-02', 'month:2027-03'], pMap, 2000),
      { paidCount: 1, exemptCount: 1, unpaidKeys: ['month:2027-03'], owedAmount: 2000 }
    );
  });
});

describe('whatsapp.ts', () => {
  it('formats full session summary and treasury report with Rupiah values', () => {
    const summaryText = whatsapp.buildSessionSummaryWA({
      meeting: { title: 'Weekly #10', meeting_date: '2027-01-06' },
      totalStudents: 100,
      presentCount: 90,
      halfPermitCount: 5,
      permitCount: 6,
      absentMembers: [{ name: 'Budi', class_name: 'X TJKT 1' }],
    });
    assert.match(summaryText, /Tanggal: Rabu, 6 Januari 2027/);
    assert.match(summaryText, /Hadir Penuh: 85/);
    assert.match(summaryText, /Hadir Setengah \(H½\): 5/);
    assert.match(summaryText, /Partisipasi Efektif: \*96%\*/);
    assert.match(summaryText, /Budi \(X TJKT 1\)/);

    const kasText = whatsapp.buildTreasurySummaryWA({
      label: 'Kas Gabungan (A20 & A21)',
      incomeA21: 120000,
      incomeA20: 60000,
      totalIncome: 180000,
      totalExpense: 30000,
      balance: 150000,
      arrearsLabel: 'Tunggakan A21',
      unpaidByClass: [{ className: 'X TJKT 1', count: 2, owed: 4000 }],
    });
    assert.match(kasText, /Pemasukan A21: Rp120\.000/);
    assert.match(kasText, /Pemasukan A20: Rp60\.000/);
    assert.match(kasText, /Ringkasan Tunggakan A21 per Kelas:/);
    assert.match(kasText, /Rp150\.000/);
    assert.match(kasText, /X TJKT 1: 2 anak \(Rp4\.000\)/);
  });
});
