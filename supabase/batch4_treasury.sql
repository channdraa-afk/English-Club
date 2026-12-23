-- ==============================================================================
-- Batch 4 (2027 Upgrade): Kas Bendahara Per Anak & Buku Kas Pengeluaran
-- - Angkatan 21 : Rp2.000 per pertemuan aktif (billing_key = 'meeting:<uuid>')
-- - Angkatan 20 : Rp2.000 per bulan (billing_key = 'month:YYYY-MM')
-- - Seluruh SELECT/INSERT/UPDATE/DELETE terkunci khusus is_treasurer_or_superadmin()
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.treasury_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    generation INTEGER NOT NULL CHECK (generation IN (20, 21)),
    billing_key TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 2000 CHECK (amount >= 0),
    method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'qris', 'transfer', 'exempt')),
    note TEXT,
    recorded_by TEXT NOT NULL DEFAULT 'Bendahara',
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (member_id, billing_key)
);

CREATE INDEX IF NOT EXISTS idx_treasury_payments_gen_key
    ON public.treasury_payments (generation, billing_key);

CREATE TABLE IF NOT EXISTS public.treasury_expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_date DATE NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'operasional',
    amount INTEGER NOT NULL CHECK (amount > 0),
    note TEXT,
    recorded_by TEXT NOT NULL DEFAULT 'Bendahara',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_treasury_expenses_date
    ON public.treasury_expenses (expense_date DESC);

ALTER TABLE public.treasury_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.treasury_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Treasury payments role only" ON public.treasury_payments;
CREATE POLICY "Treasury payments role only"
    ON public.treasury_payments FOR ALL
    USING (is_treasurer_or_superadmin())
    WITH CHECK (is_treasurer_or_superadmin());

DROP POLICY IF EXISTS "Treasury expenses role only" ON public.treasury_expenses;
CREATE POLICY "Treasury expenses role only"
    ON public.treasury_expenses FOR ALL
    USING (is_treasurer_or_superadmin())
    WITH CHECK (is_treasurer_or_superadmin());
