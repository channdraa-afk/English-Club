-- Migration: Dukungan Token Izin Setengah Mandiri (Half-Session Permit) & Kolom attendance_type
-- Tujuan: Siswa bisa melakukan presensi izin setengah mandiri dengan token khusus yang dapat dilihat read-only oleh semua mentor.

-- 1. Tambah kolom half_token pada meetings (khusus token izin setengah adik kelas)
ALTER TABLE public.meetings ADD COLUMN IF NOT EXISTS half_token TEXT;

-- 2. Tambah kolom attendance_type pada attendances ('present' | 'half_permit' | 'permit')
ALTER TABLE public.attendances ADD COLUMN IF NOT EXISTS attendance_type TEXT NOT NULL DEFAULT 'present';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'attendances_attendance_type_check'
  ) THEN
    ALTER TABLE public.attendances
    ADD CONSTRAINT attendances_attendance_type_check
    CHECK (attendance_type IN ('present', 'half_permit', 'permit'));
  END IF;
END $$;

-- Migrasi record izin surat fisik lama ke attendance_type = 'permit'
UPDATE public.attendances
SET attendance_type = 'permit'
WHERE critique = 'IZIN_SURAT_FISIK' AND attendance_type <> 'permit';

-- 3. Perbarui RPC submit_student_attendance untuk verifikasi Token Hadir Penuh vs Token Izin Setengah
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
    v_is_active BOOLEAN;
    v_is_holiday BOOLEAN;
    v_existing_id UUID;
    v_inserted_id UUID;
    v_clean_input TEXT;
    v_att_type TEXT;
BEGIN
    SELECT token, half_token, is_active, COALESCE(is_holiday, false)
    INTO v_actual_token, v_half_token, v_is_active, v_is_holiday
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
