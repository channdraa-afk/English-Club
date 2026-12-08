-- Fortress V6 (Gelombang 3): Anti-Cheat Server-Side Quiz Engine & Protected Answers
-- Menutup temuan audit #8 (skor & kunci jawaban di sisi klien)

-- 1. Kunci SELECT langsung pada tabel quizzes khusus Staf/Mentor Login & Super Admin
ALTER POLICY "Fortress: Quizzes Select Protected" ON public.quizzes
USING (is_authenticated_admin());

-- 2. Tutup INSERT langsung ke quiz_submissions oleh publik (hanya via RPC terverifikasi atau staf)
ALTER POLICY "Fortress: Quiz Submissions Insert Public" ON public.quiz_submissions
WITH CHECK (is_authenticated_admin());

-- 3. RPC Publik Aman: Mengambil sesi kuis aktif & soal TANPA field correct_option
CREATE OR REPLACE FUNCTION public.get_public_quiz(p_room_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_code TEXT;
    v_session public.quiz_sessions%ROWTYPE;
    v_quiz public.quizzes%ROWTYPE;
    v_safe_questions JSONB;
BEGIN
    v_clean_code := UPPER(TRIM(COALESCE(p_room_code, '')));
    IF v_clean_code = '' THEN
        RETURN jsonb_build_object('found', false, 'message', 'Silakan masukkan Token Ruangan.');
    END IF;

    SELECT *
    INTO v_session
    FROM public.quiz_sessions
    WHERE room_code = v_clean_code AND status = 'active'
    ORDER BY created_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'found', false,
            'message', format('Token "%s" tidak ditemukan atau sesi kuis belum dibuka oleh kakak mentor!', v_clean_code)
        );
    END IF;

    SELECT *
    INTO v_quiz
    FROM public.quizzes
    WHERE id = v_session.quiz_id;

    IF NOT FOUND OR v_quiz.questions IS NULL OR jsonb_array_length(v_quiz.questions) = 0 THEN
        RETURN jsonb_build_object(
            'found', false,
            'message', 'Paket kuis ini belum memiliki soal. Harap beritahu kakak mentor!'
        );
    END IF;

    SELECT COALESCE(jsonb_agg(q - 'correct_option'), '[]'::jsonb)
    INTO v_safe_questions
    FROM jsonb_array_elements(v_quiz.questions) AS q;

    RETURN jsonb_build_object(
        'found', true,
        'session', to_jsonb(v_session),
        'quiz', jsonb_build_object(
            'id', v_quiz.id,
            'title', v_quiz.title,
            'description', v_quiz.description,
            'questions', v_safe_questions,
            'created_at', v_quiz.created_at,
            'updated_at', v_quiz.updated_at
        )
    );
END;
$function$;

-- 4. RPC Periksa 1 Jawaban Soal Secara Real-Time (untuk feedback warna instan tanpa membocorkan seluruh kunci di awal)
CREATE OR REPLACE FUNCTION public.check_quiz_answer(
    p_session_id uuid,
    p_question_id text,
    p_selected_option integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_quiz_id UUID;
    v_questions JSONB;
    v_question JSONB;
    v_correct_option INTEGER;
BEGIN
    SELECT quiz_id
    INTO v_quiz_id
    FROM public.quiz_sessions
    WHERE id = p_session_id AND status = 'active';

    IF v_quiz_id IS NULL THEN
        RETURN jsonb_build_object('valid', false, 'message', 'Sesi kuis sudah tidak aktif.');
    END IF;

    SELECT questions INTO v_questions FROM public.quizzes WHERE id = v_quiz_id;
    IF v_questions IS NULL THEN
        RETURN jsonb_build_object('valid', false, 'message', 'Soal tidak ditemukan.');
    END IF;

    SELECT elem
    INTO v_question
    FROM jsonb_array_elements(v_questions) AS elem
    WHERE elem ->> 'id' = p_question_id
    LIMIT 1;

    IF v_question IS NULL THEN
        RETURN jsonb_build_object('valid', false, 'message', 'ID soal tidak valid.');
    END IF;

    v_correct_option := (v_question ->> 'correct_option')::integer;

    RETURN jsonb_build_object(
        'valid', true,
        'is_correct', (p_selected_option IS NOT NULL AND p_selected_option = v_correct_option),
        'correct_option', v_correct_option
    );
END;
$function$;

-- 5. RPC Hitung Skor & Simpan Hasil Kuis Secara Mutlak di Server PostgreSQL
CREATE OR REPLACE FUNCTION public.submit_quiz_attempt(
    p_session_id uuid,
    p_member_id uuid,
    p_answers jsonb DEFAULT '[]'::jsonb,
    p_total_time_seconds numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_session public.quiz_sessions%ROWTYPE;
    v_quiz public.quizzes%ROWTYPE;
    v_member public.members%ROWTYPE;
    v_existing public.quiz_submissions%ROWTYPE;
    v_q JSONB;
    v_ans JSONB;
    v_q_id TEXT;
    v_selected INTEGER;
    v_correct_option INTEGER;
    v_time_limit NUMERIC;
    v_elapsed NUMERIC;
    v_time_fraction NUMERIC;
    v_base_points INTEGER;
    v_streak INTEGER := 0;
    v_streak_bonus INTEGER;
    v_score INTEGER := 0;
    v_correct_count INTEGER := 0;
    v_total_questions INTEGER := 0;
    v_safe_total_time NUMERIC;
BEGIN
    SELECT *
    INTO v_session
    FROM public.quiz_sessions
    WHERE id = p_session_id AND status = 'active';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Sesi kuis sudah ditutup atau tidak ditemukan.');
    END IF;

    SELECT *
    INTO v_member
    FROM public.members
    WHERE id = p_member_id AND status = 'active';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Data siswa tidak valid atau tidak aktif.');
    END IF;

    SELECT *
    INTO v_existing
    FROM public.quiz_submissions
    WHERE session_id = p_session_id AND member_id = p_member_id;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_submitted', true,
            'score', v_existing.score,
            'correct_answers', v_existing.correct_answers,
            'total_questions', v_existing.total_questions
        );
    END IF;

    SELECT * INTO v_quiz FROM public.quizzes WHERE id = v_session.quiz_id;
    IF NOT FOUND OR v_quiz.questions IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Paket kuis tidak ditemukan.');
    END IF;

    v_total_questions := jsonb_array_length(v_quiz.questions);

    FOR v_q IN SELECT value FROM jsonb_array_elements(v_quiz.questions)
    LOOP
        v_q_id := v_q ->> 'id';
        v_correct_option := (v_q ->> 'correct_option')::integer;
        v_time_limit := GREATEST(1, COALESCE((v_q ->> 'time_limit')::numeric, 20));

        SELECT elem
        INTO v_ans
        FROM jsonb_array_elements(COALESCE(p_answers, '[]'::jsonb)) AS elem
        WHERE elem ->> 'question_id' = v_q_id
        LIMIT 1;

        IF v_ans IS NOT NULL AND jsonb_typeof(v_ans -> 'selected_option') = 'number' THEN
            v_selected := (v_ans ->> 'selected_option')::integer;
        ELSE
            v_selected := NULL;
        END IF;

        IF v_selected IS NOT NULL AND v_selected = v_correct_option THEN
            v_elapsed := LEAST(v_time_limit, GREATEST(0, COALESCE((v_ans ->> 'elapsed_sec')::numeric, v_time_limit)));
            v_time_fraction := LEAST(1, GREATEST(0, v_elapsed / v_time_limit));
            v_base_points := ROUND(1000 * (0.5 + 0.5 * (1 - v_time_fraction)))::integer;
            v_streak_bonus := LEAST(250, v_streak * 50);
            v_score := v_score + v_base_points + v_streak_bonus;
            v_correct_count := v_correct_count + 1;
            v_streak := v_streak + 1;
        ELSE
            v_streak := 0;
        END IF;
    END LOOP;

    v_safe_total_time := ROUND(GREATEST(0, LEAST(COALESCE(p_total_time_seconds, 0), 7200)));

    INSERT INTO public.quiz_submissions (
        session_id,
        member_id,
        member_name,
        class_name,
        score,
        correct_answers,
        total_questions,
        time_spent_seconds,
        completed_at
    ) VALUES (
        p_session_id,
        p_member_id,
        v_member.name,
        v_member.class_name,
        v_score,
        v_correct_count,
        v_total_questions,
        v_safe_total_time,
        NOW()
    )
    ON CONFLICT (session_id, member_id) DO NOTHING;

    RETURN jsonb_build_object(
        'success', true,
        'score', v_score,
        'correct_answers', v_correct_count,
        'total_questions', v_total_questions
    );
END;
$function$;
