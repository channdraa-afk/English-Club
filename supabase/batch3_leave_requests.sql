-- ==============================================================================
-- Batch 3 (2027 Upgrade): Izin Online + Foto Surat (Private Bucket) + Auto-Expire 7 Hari
-- - Siswa upload foto terkompres (< 500 KB) ke bucket private 'permit-letters'
-- - Wajib Download oleh Sekretaris/Super Admin sebelum tombol ACC diterima server
-- - File otomatis ditandai kadaluwarsa 7 hari setelah ACC/Tolak (photo_expires_at)
-- ==============================================================================

-- 1. Tabel pengajuan izin online
CREATE TABLE IF NOT EXISTS public.leave_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    reason_type TEXT NOT NULL CHECK (reason_type IN ('sakit', 'izin', 'lomba', 'lainnya')),
    note TEXT,
    photo_path TEXT,
    replaced_photo_paths TEXT[] NOT NULL DEFAULT '{}'::text[],
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    downloaded_at TIMESTAMPTZ,
    reviewed_by TEXT,
    reviewed_at TIMESTAMPTZ,
    photo_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (meeting_id, member_id)
);

ALTER TABLE public.leave_requests
    ADD COLUMN IF NOT EXISTS replaced_photo_paths TEXT[] NOT NULL DEFAULT '{}'::text[];

CREATE INDEX IF NOT EXISTS idx_leave_requests_meeting_status
    ON public.leave_requests (meeting_id, status);

CREATE INDEX IF NOT EXISTS idx_leave_requests_member_id
    ON public.leave_requests (member_id);

ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leave requests select staff" ON public.leave_requests;
CREATE POLICY "Leave requests select staff"
    ON public.leave_requests FOR SELECT
    USING (is_authenticated_admin() OR is_secretary_or_superadmin());

DROP POLICY IF EXISTS "Leave requests write secretary" ON public.leave_requests;
DROP POLICY IF EXISTS "Leave requests insert secretary" ON public.leave_requests;
CREATE POLICY "Leave requests insert secretary"
    ON public.leave_requests FOR INSERT
    WITH CHECK (is_secretary_or_superadmin());

DROP POLICY IF EXISTS "Leave requests update secretary" ON public.leave_requests;
CREATE POLICY "Leave requests update secretary"
    ON public.leave_requests FOR UPDATE
    USING (is_secretary_or_superadmin())
    WITH CHECK (is_secretary_or_superadmin());

DROP POLICY IF EXISTS "Leave requests delete secretary" ON public.leave_requests;
CREATE POLICY "Leave requests delete secretary"
    ON public.leave_requests FOR DELETE
    USING (is_secretary_or_superadmin());

-- 2. Private storage bucket 'permit-letters' (maks 500 KB, khusus gambar)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('permit-letters', 'permit-letters', false, 524288, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
    public = false,
    file_size_limit = 524288,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- Upload anon dibatasi format path UUID/UUID.(jpg|jpeg|png|webp)
DROP POLICY IF EXISTS "Permit letters upload anon" ON storage.objects;
CREATE POLICY "Permit letters upload anon"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'permit-letters'
        AND name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
    );

-- Baca & hapus foto surat khusus Sekretaris / Super Admin
DROP POLICY IF EXISTS "Permit letters select secretary" ON storage.objects;
CREATE POLICY "Permit letters select secretary"
    ON storage.objects FOR SELECT
    USING (bucket_id = 'permit-letters' AND is_secretary_or_superadmin());

DROP POLICY IF EXISTS "Permit letters delete secretary" ON storage.objects;
CREATE POLICY "Permit letters delete secretary"
    ON storage.objects FOR DELETE
    USING (bucket_id = 'permit-letters' AND is_secretary_or_superadmin());

-- 3a. RPC Siswa: Cek kelayakan sebelum upload foto (hindari file yatim di Storage)
CREATE OR REPLACE FUNCTION public.can_submit_leave_request(
    p_meeting_id UUID,
    p_member_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, extensions
AS $$
DECLARE
    v_is_holiday BOOLEAN;
    v_member_active BOOLEAN;
    v_status TEXT;
BEGIN
    SELECT COALESCE(is_holiday, false) INTO v_is_holiday
    FROM public.meetings WHERE id = p_meeting_id;
    IF v_is_holiday IS NULL THEN
        RETURN jsonb_build_object('allowed', false, 'message', 'Sesi pertemuan tidak ditemukan.');
    END IF;
    IF v_is_holiday THEN
        RETURN jsonb_build_object('allowed', false, 'message', 'Pertemuan ini sedang libur, tidak perlu mengajukan izin.');
    END IF;

    SELECT (status = 'active') INTO v_member_active
    FROM public.members WHERE id = p_member_id;
    IF NOT COALESCE(v_member_active, false) THEN
        RETURN jsonb_build_object('allowed', false, 'message', 'Data siswa tidak ditemukan atau nonaktif.');
    END IF;

    SELECT status INTO v_status
    FROM public.leave_requests
    WHERE meeting_id = p_meeting_id AND member_id = p_member_id;

    IF v_status = 'approved' THEN
        RETURN jsonb_build_object('allowed', false, 'message', 'Izin kamu untuk pertemuan ini sudah disetujui!');
    END IF;
    IF v_status = 'pending' THEN
        RETURN jsonb_build_object('allowed', false, 'message', 'Pengajuan izinmu sudah masuk dan menunggu diperiksa Sekretaris.');
    END IF;

    RETURN jsonb_build_object('allowed', true);
END;
$$;

-- 3b. RPC Siswa: Ajukan izin online beserta path foto surat
CREATE OR REPLACE FUNCTION public.submit_leave_request(
    p_meeting_id UUID,
    p_member_id UUID,
    p_reason_type TEXT,
    p_note TEXT DEFAULT NULL,
    p_photo_path TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_is_holiday BOOLEAN;
    v_member_active BOOLEAN;
    v_existing public.leave_requests%ROWTYPE;
    v_clean_reason TEXT;
    v_clean_note TEXT;
    v_id UUID;
BEGIN
    v_clean_reason := LOWER(TRIM(COALESCE(p_reason_type, '')));
    IF v_clean_reason NOT IN ('sakit', 'izin', 'lomba', 'lainnya') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Alasan izin tidak valid.');
    END IF;

    IF p_photo_path IS NULL OR p_photo_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Foto surat izin wajib diunggah dengan benar.');
    END IF;

    SELECT COALESCE(is_holiday, false) INTO v_is_holiday
    FROM public.meetings WHERE id = p_meeting_id;
    IF v_is_holiday IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Sesi pertemuan tidak ditemukan.');
    END IF;
    IF v_is_holiday THEN
        RETURN jsonb_build_object('success', false, 'message', 'Pertemuan ini sedang libur, tidak perlu mengajukan izin.');
    END IF;

    SELECT (status = 'active') INTO v_member_active
    FROM public.members WHERE id = p_member_id;
    IF NOT COALESCE(v_member_active, false) THEN
        RETURN jsonb_build_object('success', false, 'message', 'Data siswa tidak ditemukan atau nonaktif.');
    END IF;

    v_clean_note := LEFT(NULLIF(TRIM(COALESCE(p_note, '')), ''), 300);

    SELECT * INTO v_existing
    FROM public.leave_requests
    WHERE meeting_id = p_meeting_id AND member_id = p_member_id;

    IF FOUND THEN
        IF v_existing.status = 'approved' THEN
            RETURN jsonb_build_object('success', false, 'message', 'Izin kamu untuk pertemuan ini sudah disetujui!');
        END IF;
        IF v_existing.status = 'pending' THEN
            RETURN jsonb_build_object('success', false, 'message', 'Pengajuan izinmu sudah masuk dan menunggu diperiksa Sekretaris.');
        END IF;
        -- Jika sebelumnya ditolak, izinkan ajukan ulang & antrekan foto lama untuk dibersihkan
        UPDATE public.leave_requests
        SET reason_type = v_clean_reason,
            note = v_clean_note,
            photo_path = p_photo_path,
            replaced_photo_paths = CASE
                WHEN v_existing.photo_path IS NOT NULL AND v_existing.photo_path <> ''
                THEN array_append(COALESCE(v_existing.replaced_photo_paths, '{}'::text[]), v_existing.photo_path)
                ELSE COALESCE(v_existing.replaced_photo_paths, '{}'::text[])
            END,
            status = 'pending',
            downloaded_at = NULL,
            reviewed_by = NULL,
            reviewed_at = NULL,
            photo_expires_at = NULL,
            created_at = NOW()
        WHERE id = v_existing.id
        RETURNING id INTO v_id;

        RETURN jsonb_build_object('success', true, 'id', v_id);
    END IF;

    INSERT INTO public.leave_requests (meeting_id, member_id, reason_type, note, photo_path)
    VALUES (p_meeting_id, p_member_id, v_clean_reason, v_clean_note, p_photo_path)
    RETURNING id INTO v_id;

    RETURN jsonb_build_object('success', true, 'id', v_id);
END;
$$;

-- 4. RPC Sekretaris / Super Admin: Catat bukti bahwa surat sudah diunduh
CREATE OR REPLACE FUNCTION public.mark_leave_downloaded(p_request_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    IF NOT is_secretary_or_superadmin() THEN
        RAISE EXCEPTION 'Unauthorized: Khusus Sekretaris atau Super Admin.';
    END IF;

    UPDATE public.leave_requests
    SET downloaded_at = COALESCE(downloaded_at, NOW())
    WHERE id = p_request_id;

    RETURN FOUND;
END;
$$;

-- 5. RPC Sekretaris / Super Admin: ACC / Tolak (ACC wajib sudah diunduh + set auto-expire 7 hari)
CREATE OR REPLACE FUNCTION public.review_leave_request(
    p_request_id UUID,
    p_decision TEXT,
    p_reviewer TEXT DEFAULT 'Sekretaris'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_req public.leave_requests%ROWTYPE;
    v_label TEXT;
    v_note_text TEXT;
BEGIN
    IF NOT is_secretary_or_superadmin() THEN
        RETURN jsonb_build_object('success', false, 'message', 'Hanya Sekretaris atau Super Admin yang dapat memverifikasi izin.');
    END IF;

    IF p_decision NOT IN ('approved', 'rejected') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Keputusan tidak valid.');
    END IF;

    SELECT * INTO v_req FROM public.leave_requests WHERE id = p_request_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Pengajuan izin tidak ditemukan.');
    END IF;

    IF v_req.status <> 'pending' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Pengajuan ini sudah diproses sebelumnya.');
    END IF;

    IF p_decision = 'approved' AND v_req.downloaded_at IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Wajib download surat izin terlebih dahulu sebelum ACC.');
    END IF;

    UPDATE public.leave_requests
    SET status = p_decision,
        reviewed_by = COALESCE(NULLIF(TRIM(p_reviewer), ''), 'Sekretaris'),
        reviewed_at = NOW(),
        photo_expires_at = NOW() + INTERVAL '7 days'
    WHERE id = p_request_id;

    IF p_decision = 'approved' THEN
        v_label := UPPER(LEFT(v_req.reason_type, 1)) || SUBSTRING(v_req.reason_type FROM 2);
        v_note_text := 'Izin Online ACC (' || v_label || ')' ||
            CASE WHEN v_req.note IS NOT NULL AND v_req.note <> '' THEN ': ' || v_req.note ELSE '' END;

        INSERT INTO public.attendances (
            meeting_id, member_id, attendance_type, feedback_rating, critique, next_agenda_suggestion, is_anonymous
        ) VALUES (
            v_req.meeting_id, v_req.member_id, 'permit', 'okay', 'IZIN_ONLINE', v_note_text, false
        )
        ON CONFLICT (meeting_id, member_id) DO NOTHING;
    END IF;

    RETURN jsonb_build_object('success', true, 'status', p_decision);
END;
$$;

-- 6. RPC Bersihkan referensi foto yang sudah melewati 7 hari & foto lama hasil ajukan ulang
DROP FUNCTION IF EXISTS public.clear_expired_leave_photos(UUID[]);
CREATE OR REPLACE FUNCTION public.clear_expired_leave_photos(
    p_request_ids UUID[] DEFAULT '{}'::uuid[],
    p_replaced_ids UUID[] DEFAULT '{}'::uuid[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_expired_count INTEGER := 0;
    v_replaced_count INTEGER := 0;
BEGIN
    IF NOT is_secretary_or_superadmin() THEN
        RAISE EXCEPTION 'Unauthorized: Khusus Sekretaris atau Super Admin.';
    END IF;

    IF COALESCE(array_length(p_request_ids, 1), 0) > 0 THEN
        UPDATE public.leave_requests
        SET photo_path = NULL
        WHERE id = ANY(p_request_ids)
          AND photo_expires_at IS NOT NULL
          AND photo_expires_at < NOW();
        GET DIAGNOSTICS v_expired_count = ROW_COUNT;
    END IF;

    IF COALESCE(array_length(p_replaced_ids, 1), 0) > 0 THEN
        UPDATE public.leave_requests
        SET replaced_photo_paths = '{}'::text[]
        WHERE id = ANY(p_replaced_ids);
        GET DIAGNOSTICS v_replaced_count = ROW_COUNT;
    END IF;

    RETURN v_expired_count + v_replaced_count;
END;
$$;
