-- ==============================================================================
-- Batch 2 (2027 Upgrade): Auth Rahasia Bendahara & Sekretaris + Session Version
-- PENTING: Ganti placeholder <ISI_PASSWORD_BENDAHARA> dan <ISI_PASSWORD_SEKRETARIS>
-- langsung di Supabase SQL Editor (JANGAN pernah commit password asli ke GitHub).
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Pastikan session_hmac_secret sudah ada (tanpa fallback hardcode)
INSERT INTO public.system_secrets (key, secret_hash)
SELECT 'session_hmac_secret', encode(gen_random_bytes(32), 'hex')
WHERE NOT EXISTS (SELECT 1 FROM public.system_secrets WHERE key = 'session_hmac_secret');

-- 2. Inisialisasi hash sandi & versi sesi Bendahara & Sekretaris (DO NOTHING bila sudah ada)
INSERT INTO public.system_secrets (key, secret_hash) VALUES
    ('treasurer_password_hash', encode(digest('ec_role_salt_2027_treasurer_<ISI_PASSWORD_BENDAHARA>', 'sha256'), 'hex')),
    ('treasurer_session_version', '1'),
    ('secretary_password_hash', encode(digest('ec_role_salt_2027_secretary_<ISI_PASSWORD_SEKRETARIS>', 'sha256'), 'hex')),
    ('secretary_session_version', '1')
ON CONFLICT (key) DO NOTHING;

-- 3. Helper internal HMAC (fail-closed jika secret tidak tersedia)
CREATE OR REPLACE FUNCTION public.compute_role_hmac(p_payload TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, extensions
AS $$
DECLARE
    v_secret TEXT;
BEGIN
    SELECT secret_hash INTO v_secret
    FROM public.system_secrets
    WHERE key = 'session_hmac_secret';

    IF v_secret IS NULL OR v_secret = '' THEN
        RETURN NULL;
    END IF;

    RETURN encode(hmac(p_payload::bytea, v_secret::bytea, 'sha256'), 'hex');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.compute_role_hmac(TEXT) FROM PUBLIC, anon, authenticated;

-- 4. Verifikasi sandi peran & terbitkan token persisten berversi (session_version)
-- shortcut: client-side lockout only; use >= 8 char passwords in prod until server rate-limiting is added
CREATE OR REPLACE FUNCTION public.verify_role_password(
    p_role TEXT,
    p_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, extensions
AS $$
DECLARE
    v_expected_hash TEXT;
    v_computed_hash TEXT;
    v_version TEXT;
    v_payload TEXT;
    v_sig TEXT;
BEGIN
    IF p_role NOT IN ('treasurer', 'secretary') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Peran tidak valid.');
    END IF;

    IF p_password IS NULL OR TRIM(p_password) = '' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Sandi tidak boleh kosong.');
    END IF;

    SELECT secret_hash INTO v_expected_hash
    FROM public.system_secrets
    WHERE key = p_role || '_password_hash';

    IF v_expected_hash IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Sandi peran belum dikonfigurasi.');
    END IF;

    v_computed_hash := encode(digest('ec_role_salt_2027_' || p_role || '_' || TRIM(p_password), 'sha256'), 'hex');

    IF v_computed_hash <> v_expected_hash THEN
        RETURN jsonb_build_object('success', false, 'message', 'Sandi tidak sesuai.');
    END IF;

    SELECT COALESCE(secret_hash, '1') INTO v_version
    FROM public.system_secrets
    WHERE key = p_role || '_session_version';

    v_payload := p_role || ':' || COALESCE(v_version, '1') || ':' || EXTRACT(EPOCH FROM NOW())::bigint::text;
    v_sig := public.compute_role_hmac(v_payload);

    IF v_sig IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Konfigurasi sesi server tidak lengkap.');
    END IF;

    RETURN jsonb_build_object('success', true, 'session_token', v_sig || '.' || v_payload);
END;
$$;

-- 5. Validasi token sesi peran terhadap signature & session_version terbaru
CREATE OR REPLACE FUNCTION public.validate_role_session(
    p_role TEXT,
    p_token TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, extensions
AS $$
DECLARE
    v_parts TEXT[];
    v_data_parts TEXT[];
    v_sig TEXT;
    v_payload TEXT;
    v_expected_sig TEXT;
    v_current_version TEXT;
BEGIN
    IF p_role NOT IN ('treasurer', 'secretary') OR p_token IS NULL OR length(p_token) < 32 THEN
        RETURN FALSE;
    END IF;

    v_parts := string_to_array(p_token, '.');
    IF array_length(v_parts, 1) <> 2 THEN
        RETURN FALSE;
    END IF;

    v_sig := v_parts[1];
    v_payload := v_parts[2];
    v_data_parts := string_to_array(v_payload, ':');

    IF array_length(v_data_parts, 1) <> 3 OR v_data_parts[1] <> p_role THEN
        RETURN FALSE;
    END IF;

    SELECT COALESCE(secret_hash, '1') INTO v_current_version
    FROM public.system_secrets
    WHERE key = p_role || '_session_version';

    IF v_data_parts[2] <> COALESCE(v_current_version, '1') THEN
        RETURN FALSE;
    END IF;

    v_expected_sig := public.compute_role_hmac(v_payload);
    RETURN v_expected_sig IS NOT NULL AND v_sig = v_expected_sig;
EXCEPTION WHEN OTHERS THEN
    RETURN FALSE;
END;
$$;

-- 6. Ganti sandi peran (meningkatkan session_version agar perangkat lama otomatis logout!)
CREATE OR REPLACE FUNCTION public.update_role_password(
    p_role TEXT,
    p_current_password TEXT,
    p_new_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_expected_hash TEXT;
    v_computed_hash TEXT;
    v_next_version INTEGER;
    v_new_hash TEXT;
    v_payload TEXT;
    v_sig TEXT;
BEGIN
    IF p_role NOT IN ('treasurer', 'secretary') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Peran tidak valid.');
    END IF;

    IF p_new_password IS NULL OR length(TRIM(p_new_password)) < 6 THEN
        RETURN jsonb_build_object('success', false, 'message', 'Sandi baru minimal 6 karakter.');
    END IF;

    IF NOT is_superadmin() THEN
        SELECT secret_hash INTO v_expected_hash
        FROM public.system_secrets
        WHERE key = p_role || '_password_hash';

        v_computed_hash := encode(digest('ec_role_salt_2027_' || p_role || '_' || TRIM(COALESCE(p_current_password, '')), 'sha256'), 'hex');
        IF v_expected_hash IS NULL OR v_computed_hash <> v_expected_hash THEN
            RETURN jsonb_build_object('success', false, 'message', 'Sandi saat ini salah.');
        END IF;
    END IF;

    v_new_hash := encode(digest('ec_role_salt_2027_' || p_role || '_' || TRIM(p_new_password), 'sha256'), 'hex');

    SELECT COALESCE(secret_hash, '1')::integer + 1 INTO v_next_version
    FROM public.system_secrets
    WHERE key = p_role || '_session_version';

    v_next_version := COALESCE(v_next_version, 2);

    v_payload := p_role || ':' || v_next_version::text || ':' || EXTRACT(EPOCH FROM NOW())::bigint::text;
    v_sig := public.compute_role_hmac(v_payload);

    IF v_sig IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Konfigurasi sesi server tidak lengkap.');
    END IF;

    INSERT INTO public.system_secrets (key, secret_hash, updated_at)
    VALUES (p_role || '_password_hash', v_new_hash, NOW())
    ON CONFLICT (key) DO UPDATE SET secret_hash = EXCLUDED.secret_hash, updated_at = NOW();

    INSERT INTO public.system_secrets (key, secret_hash, updated_at)
    VALUES (p_role || '_session_version', v_next_version::text, NOW())
    ON CONFLICT (key) DO UPDATE SET secret_hash = EXCLUDED.secret_hash, updated_at = NOW();

    RETURN jsonb_build_object('success', true, 'session_token', v_sig || '.' || v_payload);
END;
$$;

-- 7. Helper RBAC header terpisah (tidak menimpa x-session-token milik mentor)
CREATE OR REPLACE FUNCTION public.is_treasurer_or_superadmin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, extensions
AS $$
DECLARE
    req_headers JSON;
    v_token TEXT;
BEGIN
    IF is_superadmin() THEN
        RETURN TRUE;
    END IF;
    req_headers := NULLIF(current_setting('request.headers', true), '')::json;
    IF req_headers IS NULL THEN
        RETURN FALSE;
    END IF;
    v_token := req_headers->>'x-treasurer-token';
    RETURN public.validate_role_session('treasurer', v_token);
EXCEPTION WHEN OTHERS THEN
    RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_secretary_or_superadmin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, extensions
AS $$
DECLARE
    req_headers JSON;
    v_token TEXT;
BEGIN
    IF is_superadmin() THEN
        RETURN TRUE;
    END IF;
    req_headers := NULLIF(current_setting('request.headers', true), '')::json;
    IF req_headers IS NULL THEN
        RETURN FALSE;
    END IF;
    v_token := req_headers->>'x-secretary-token';
    RETURN public.validate_role_session('secretary', v_token);
EXCEPTION WHEN OTHERS THEN
    RETURN FALSE;
END;
$$;
