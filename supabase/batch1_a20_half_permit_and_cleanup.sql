-- Batch 1 (2027 Upgrade): Izin Setengah Sesi A20 (pakai half_token yang sama sejak 15:40 WIB)
-- Aturan waktu server (Asia/Jakarta):
--   - half_token (izin setengah A20)  : 15:40:00 - 18:05:00 WIB (sama masa berlakunya dengan token pengurus)
--   - mentor_token (hadir penuh A20)  : 16:10:00 - 18:05:00 WIB
--   - Super Admin, manual_bypass, atau sandbox 'COBA' tetap bebas batas waktu.

CREATE OR REPLACE FUNCTION public.submit_mentor_attendance(
    p_meeting_id UUID,
    p_member_id UUID,
    p_token_input TEXT,
    p_feedback_rating TEXT DEFAULT 'super_fun',
    p_critique TEXT DEFAULT NULL,
    p_next_agenda TEXT DEFAULT NULL,
    p_is_anonymous BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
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
    v_clean_input TEXT;
    v_att_type TEXT;
    v_existing_id UUID;
BEGIN
    SELECT token, half_token, meeting_date, is_active, COALESCE(is_holiday, false)
    INTO v_actual_token, v_half_token, v_meeting_date, v_is_active, v_is_holiday
    FROM public.meetings
    WHERE id = p_meeting_id;

    IF v_actual_token IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Sesi pertemuan tidak ditemukan.');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.members
        WHERE id = p_member_id AND generation = 20 AND status = 'active'
    ) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_MEMBER',
            'message', 'Hanya pengurus aktif Angkatan 20 yang dapat mengisi presensi ini.'
        );
    END IF;

    IF NOT is_superadmin() THEN
        IF v_is_holiday THEN
            RETURN jsonb_build_object('success', false, 'code', 'HOLIDAY', 'message', 'Pertemuan ini sedang libur.');
        END IF;

        IF NOT v_is_active THEN
            RETURN jsonb_build_object('success', false, 'code', 'INACTIVE', 'message', 'Sesi pertemuan ini sudah ditutup.');
        END IF;

        SELECT COALESCE(value::text = 'true', false)
        INTO v_manual_bypass
        FROM public.app_settings
        WHERE key = 'manual_bypass';

        v_clean_input := UPPER(TRIM(COALESCE(p_token_input, '')));
        IF v_clean_input = '' THEN
            RETURN jsonb_build_object('success', false, 'code', 'EMPTY_TOKEN', 'message', 'Token tidak boleh kosong.');
        END IF;

        -- Tolak token hadir penuh A21
        IF v_clean_input = UPPER(TRIM(v_actual_token)) THEN
            RETURN jsonb_build_object('success', false, 'code', 'STUDENT_TOKEN', 'message', 'Ini token adik kelas! Masukkan Token Pengurus A20 atau Token Izin Setengah.');
        END IF;

        v_wib_now := NOW() AT TIME ZONE 'Asia/Jakarta';
        v_wib_date := v_wib_now::DATE;
        v_wib_time := v_wib_now::TIME;

        -- Cek apakah pakai half_token (sama dengan A21) atau token pengurus
        IF v_half_token IS NOT NULL AND TRIM(v_half_token) <> '' AND v_clean_input = UPPER(TRIM(v_half_token)) THEN
            v_att_type := 'half_permit';
            IF NOT COALESCE(v_manual_bypass, false) AND UPPER(TRIM(v_actual_token)) <> 'COBA' THEN
                IF v_meeting_date IS NOT NULL AND v_wib_date <> v_meeting_date THEN
                    RETURN jsonb_build_object('success', false, 'code', 'WRONG_DATE', 'message', 'Presensi hanya dibuka tepat pada tanggal sesi berlangsung.');
                END IF;
                IF v_wib_time < TIME '15:40:00' OR v_wib_time > TIME '18:05:00' THEN
                    RETURN jsonb_build_object('success', false, 'code', 'OUTSIDE_WINDOW', 'message', 'Token izin setengah A20 berlaku pukul 15:40 - 18:00 WIB.');
                END IF;
            END IF;
        ELSIF verify_mentor_token(v_clean_input) THEN
            v_att_type := 'present';
            IF NOT COALESCE(v_manual_bypass, false) AND UPPER(TRIM(v_actual_token)) <> 'COBA' THEN
                IF v_meeting_date IS NOT NULL AND v_wib_date <> v_meeting_date THEN
                    RETURN jsonb_build_object('success', false, 'code', 'WRONG_DATE', 'message', 'Presensi hanya dibuka tepat pada tanggal sesi berlangsung.');
                END IF;
                IF v_wib_time < TIME '16:10:00' THEN
                    RETURN jsonb_build_object('success', false, 'code', 'BEFORE_1610', 'message', 'Presensi hadir penuh pengurus baru dibuka pukul 16:10 WIB.');
                END IF;
                IF v_wib_time > TIME '18:05:00' THEN
                    RETURN jsonb_build_object('success', false, 'code', 'OUTSIDE_WINDOW', 'message', 'Batas presensi pengurus (18:00 WIB) sudah lewat.');
                END IF;
            END IF;
        ELSE
            RETURN jsonb_build_object(
                'success', false,
                'code', 'INVALID_TOKEN',
                'message', 'Token salah! Masukkan Token Pengurus A20 atau Token Izin Setengah.'
            );
        END IF;
    ELSE
        v_att_type := 'present';
    END IF;

    SELECT id INTO v_existing_id
    FROM public.attendances
    WHERE meeting_id = p_meeting_id AND member_id = p_member_id;

    IF v_existing_id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'DUPLICATE', 'message', 'Kamu sudah tercatat hadir di pertemuan ini!');
    END IF;

    INSERT INTO public.attendances (
        meeting_id, member_id, attendance_type, feedback_rating, critique, next_agenda_suggestion, is_anonymous
    ) VALUES (
        p_meeting_id, p_member_id, v_att_type, p_feedback_rating, p_critique, p_next_agenda, p_is_anonymous
    );

    RETURN jsonb_build_object('success', true, 'attendance_type', v_att_type);
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'message', SQLERRM);
END;
$$;

-- OPSIONAL (jalankan manual di SQL Editor setelah frontend baru deploy untuk hapus RPC lama):
-- DROP FUNCTION IF EXISTS public.auth_hanan_pin(text);
-- DROP FUNCTION IF EXISTS public.update_hanan_pin(text, text);
-- DELETE FROM public.system_secrets WHERE key = 'hanan_pin_hash';
