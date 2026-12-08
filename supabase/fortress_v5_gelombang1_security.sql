-- Fortress V5 (Gelombang 1): Kunci Akses Token Meetings, Auth update_mentor_token, & Jam Server WIB Siswa
-- Menutup temuan audit #1, #7, #9, dan #10

-- 1. Kunci SELECT langsung pada tabel meetings khusus Staf/Mentor Login & Super Admin
ALTER POLICY "Fortress: Meetings Select Public" ON public.meetings
USING (is_authenticated_admin());

-- 2. RPC Publik Aman: hanya mengembalikan metadata non-rahasia (tanpa token, half_token, mentor_token)
CREATE OR REPLACE FUNCTION public.get_public_meetings()
RETURNS TABLE (
    id uuid,
    meeting_date date,
    title text,
    is_active boolean,
    is_holiday boolean,
    holiday_reason text,
    word_of_the_day text,
    word_meaning text,
    created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
    SELECT
        id,
        meeting_date,
        title,
        is_active,
        COALESCE(is_holiday, false) AS is_holiday,
        holiday_reason,
        word_of_the_day,
        word_meaning,
        created_at
    FROM public.meetings
    ORDER BY meeting_date DESC;
$$;

-- 3. Kunci update_mentor_token khusus Super Admin
CREATE OR REPLACE FUNCTION public.update_mentor_token(new_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
    IF NOT is_superadmin() THEN
        RAISE EXCEPTION 'Unauthorized: Hanya Super Admin yang dapat mengubah token pengurus.';
    END IF;

    IF new_token IS NULL OR TRIM(new_token) = '' THEN
        RETURN FALSE;
    END IF;

    UPDATE system_secrets
    SET secret_hash = encode(digest('ec_mentor_token_salt_2026_' || UPPER(TRIM(new_token)), 'sha256'), 'hex'),
        updated_at = NOW()
    WHERE key = 'mentor_token_hash';

    RETURN TRUE;
END;
$function$;

-- 4. Perkuat submit_student_attendance dengan cek jam server WIB & tanggal sesi
CREATE OR REPLACE FUNCTION public.submit_student_attendance(
    p_meeting_id uuid,
    p_member_id uuid,
    p_token_input text,
    p_feedback_rating text DEFAULT 'super_fun'::text,
    p_critique text DEFAULT NULL::text,
    p_next_agenda text DEFAULT NULL::text,
    p_is_anonymous boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_actual_token TEXT;
    v_half_token TEXT;
    v_meeting_date DATE;
    v_is_active BOOLEAN;
    v_is_holiday BOOLEAN;
    v_manual_bypass BOOLEAN;
    v_wib_now TIMESTAMP;
    v_wib_date DATE;
    v_wib_time TIME;
    v_existing_id UUID;
    v_inserted_id UUID;
    v_clean_input TEXT;
    v_att_type TEXT;
BEGIN
    SELECT token, half_token, meeting_date, is_active, COALESCE(is_holiday, false)
    INTO v_actual_token, v_half_token, v_meeting_date, v_is_active, v_is_holiday
    FROM public.meetings
    WHERE id = p_meeting_id;

    IF v_actual_token IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Sesi pertemuan tidak ditemukan.');
    END IF;

    IF v_is_holiday THEN
        RETURN jsonb_build_object('success', false, 'message', 'Pertemuan ini sedang libur.');
    END IF;

    IF NOT v_is_active THEN
        RETURN jsonb_build_object('success', false, 'message', 'Sesi pertemuan ini sudah ditutup atau tidak aktif.');
    END IF;

    -- Validasi jam & tanggal server WIB (kecuali Super Admin, mode override manual, atau sandbox COBA)
    SELECT COALESCE(value::text = 'true', false)
    INTO v_manual_bypass
    FROM public.app_settings
    WHERE key = 'manual_bypass';

    IF NOT is_superadmin()
       AND NOT COALESCE(v_manual_bypass, false)
       AND UPPER(TRIM(v_actual_token)) <> 'COBA'
    THEN
        v_wib_now := NOW() AT TIME ZONE 'Asia/Jakarta';
        v_wib_date := v_wib_now::DATE;
        v_wib_time := v_wib_now::TIME;

        IF v_meeting_date IS NOT NULL AND v_wib_date <> v_meeting_date THEN
            RETURN jsonb_build_object('success', false, 'message', 'Presensi hanya dibuka tepat pada tanggal sesi berlangsung.');
        END IF;

        IF v_wib_time < TIME '15:40:00' OR v_wib_time > TIME '17:35:00' THEN
            RETURN jsonb_build_object('success', false, 'message', 'Di luar jam presensi resmi (15:40 - 17:30 WIB).');
        END IF;
    END IF;

    v_clean_input := UPPER(TRIM(COALESCE(p_token_input, '')));
    IF v_clean_input = '' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Token tidak boleh kosong.');
    END IF;

    IF v_clean_input = UPPER(TRIM(v_actual_token)) THEN
        v_att_type := 'present';
    ELSIF v_half_token IS NOT NULL AND TRIM(v_half_token) <> '' AND v_clean_input = UPPER(TRIM(v_half_token)) THEN
        v_att_type := 'half_permit';
    ELSE
        RETURN jsonb_build_object('success', false, 'message', 'Token salah! Pastikan kamu menyalin token hadir penuh atau token izin setengah dengan benar.');
    END IF;

    SELECT id INTO v_existing_id
    FROM public.attendances
    WHERE meeting_id = p_meeting_id AND member_id = p_member_id;

    IF v_existing_id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Kamu sudah mengisi presensi pada pertemuan ini!');
    END IF;

    INSERT INTO public.attendances (
        meeting_id,
        member_id,
        attendance_type,
        feedback_rating,
        critique,
        next_agenda_suggestion,
        is_anonymous,
        submitted_at
    ) VALUES (
        p_meeting_id,
        p_member_id,
        v_att_type,
        p_feedback_rating,
        p_critique,
        p_next_agenda,
        p_is_anonymous,
        NOW()
    ) RETURNING id INTO v_inserted_id;

    RETURN jsonb_build_object(
        'success', true,
        'attendance_id', v_inserted_id,
        'attendance_type', v_att_type
    );
END;
$function$;
