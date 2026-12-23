import { Meeting, TreasuryExpense, TreasuryPayment } from '../types/database';

export const DUES_AMOUNT = 2000;
export const TREASURY_START_MONTH = '2027-01';

export const meetingBillingKey = (meetingId: string): string => `meeting:${meetingId}`;
export const monthBillingKey = (monthStr: string): string => `month:${monthStr}`;

/**
 * Formats an integer Rupiah amount using Indonesian dot thousands separators.
 */
export function formatRupiah(amount: number): string {
  const rounded = Math.round(amount || 0);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `-Rp${absFormatted}` : `Rp${absFormatted}`;
}

/**
 * Allocates a bulk/rapel integer payment across ordered unpaid billing keys.
 * Returns the selected keys, allocated Rupiah amount, and any leftover remainder.
 */
export function allocateRapelSlots(
  totalAmount: number,
  unpaidBillingKeys: string[],
  unitAmount: number = DUES_AMOUNT
): { keysToPay: string[]; allocatedAmount: number; remainder: number } {
  const safeTotal = Math.max(0, Math.floor(totalAmount || 0));
  const safeUnit = Math.max(1, Math.floor(unitAmount || DUES_AMOUNT));
  const slotCount = Math.min(Math.floor(safeTotal / safeUnit), unpaidBillingKeys.length);
  const keysToPay = unpaidBillingKeys.slice(0, slotCount);
  const allocatedAmount = slotCount * safeUnit;
  return {
    keysToPay,
    allocatedAmount,
    remainder: safeTotal - allocatedAmount,
  };
}

/**
 * Computes real-time income, expenses, and cash balance (exempt/dispensation contributes Rp0).
 */
export function computeTreasurySummary(
  payments: (Pick<TreasuryPayment, 'amount' | 'method'> & { generation?: 20 | 21 })[],
  expenses: Pick<TreasuryExpense, 'amount'>[]
) {
  let totalIncome = 0;
  let incomeA21 = 0;
  let incomeA20 = 0;
  let paidCount = 0;
  let exemptCount = 0;

  for (const p of payments) {
    if (p.method === 'exempt') {
      exemptCount += 1;
    } else {
      const amt = Math.max(0, Math.round(p.amount || 0));
      paidCount += 1;
      totalIncome += amt;
      if (p.generation === 21) incomeA21 += amt;
      else if (p.generation === 20) incomeA20 += amt;
    }
  }

  let totalExpense = 0;
  for (const e of expenses) {
    totalExpense += Math.max(0, Math.round(e.amount || 0));
  }

  return {
    totalIncome,
    incomeA21,
    incomeA20,
    totalExpense,
    balance: totalIncome - totalExpense,
    paidCount,
    exemptCount,
  };
}

/**
 * Computes arrears for one member against the given ordered billing keys.
 */
export function computeMemberArrears(
  memberId: string,
  billingKeys: string[],
  paymentByMemberKey: Map<string, TreasuryPayment>,
  unitAmount: number = DUES_AMOUNT
) {
  let paidCount = 0;
  let exemptCount = 0;
  const unpaidKeys: string[] = [];

  for (const key of billingKeys) {
    const p = paymentByMemberKey.get(`${memberId}|${key}`);
    if (!p) {
      unpaidKeys.push(key);
    } else if (p.method === 'exempt') {
      exemptCount += 1;
    } else {
      paidCount += 1;
    }
  }

  return {
    paidCount,
    exemptCount,
    unpaidKeys,
    owedAmount: unpaidKeys.length * unitAmount,
  };
}

/**
 * Builds distinct YYYY-MM month options from official meetings on or after startMonth (default 2027-01).
 */
export function buildMonthOptions(
  meetings: Meeting[],
  currentMonthWib: string,
  startMonth: string = TREASURY_START_MONTH
): string[] {
  const set = new Set<string>();
  if (currentMonthWib >= startMonth) {
    set.add(currentMonthWib);
  }
  for (const m of meetings) {
    if (m.meeting_date && /^\d{4}-\d{2}/.test(m.meeting_date)) {
      const month = m.meeting_date.slice(0, 7);
      if (month >= startMonth) set.add(month);
    }
  }
  if (set.size === 0) {
    set.add(startMonth);
  }
  return Array.from(set).sort();
}
