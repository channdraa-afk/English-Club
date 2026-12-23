import React, { useState, useEffect } from 'react';
import { Lock, KeyRound, X, AlertCircle, Eye, EyeOff, Timer, Wallet, FileSignature, Check } from 'lucide-react';
import { TactileButton } from '../TactileButton';
import { sound } from '../../lib/audio';
import { safeStorage } from '../../lib/storage';
import { supabase } from '../../lib/supabase';

export type RoleType = 'treasurer' | 'secretary';

export const ROLE_SESSION_KEYS: Record<RoleType, string> = {
  treasurer: 'ec_treasurer_sig',
  secretary: 'ec_secretary_sig',
};

const ROLE_META: Record<
  RoleType,
  { title: string; subtitle: string; badge: string; accent: string; border: string; iconBg: string }
> = {
  treasurer: {
    title: 'Akses Bendahara',
    subtitle: 'Pengelolaan kas A21/A20 & pengeluaran',
    badge: 'Bendahara',
    accent: 'text-teal-700',
    border: 'border-teal-500 shadow-[0_8px_0_0_#0f766e]',
    iconBg: 'bg-teal-100 text-teal-700 border-teal-300',
  },
  secretary: {
    title: 'Akses Sekretaris',
    subtitle: 'Verifikasi surat izin & arsip kehadiran',
    badge: 'Sekretaris',
    accent: 'text-blue-700',
    border: 'border-blue-500 shadow-[0_8px_0_0_#1d4ed8]',
    iconBg: 'bg-blue-100 text-blue-700 border-blue-300',
  },
};

interface RoleSecretModalProps {
  role: RoleType | null;
  mode?: 'login' | 'change_password';
  isSuperAdmin?: boolean;
  onClose: () => void;
  onSuccess: (role: RoleType, sessionToken: string) => void;
}

export const RoleSecretModal: React.FC<RoleSecretModalProps> = ({
  role,
  mode = 'login',
  isSuperAdmin = false,
  onClose,
  onSuccess,
}) => {
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  useEffect(() => {
    if (!role || mode !== 'login') {
      setLockoutSeconds(0);
      return;
    }

    const lockoutKey = `ec_role_lockout_${role}`;
    const checkLockout = () => {
      const until = Number(safeStorage.get(lockoutKey) || 0);
      const now = Date.now();
      if (until > now) {
        setLockoutSeconds(Math.ceil((until - now) / 1000));
      } else {
        setLockoutSeconds(0);
        safeStorage.remove(lockoutKey);
      }
    };

    checkLockout();
    const interval = setInterval(checkLockout, 1000);
    return () => clearInterval(interval);
  }, [role, mode]);

  if (!role) return null;

  const meta = ROLE_META[role];
  const Icon = role === 'treasurer' ? Wallet : FileSignature;

  const resetAndClose = () => {
    setPassword('');
    setNewPassword('');
    setError(null);
    setSuccessMsg(null);
    onClose();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutSeconds > 0 || !password.trim() || isSubmitting) return;

    setError(null);
    setIsSubmitting(true);
    const failKey = `ec_role_fail_${role}`;
    const lockoutKey = `ec_role_lockout_${role}`;

    try {
      const { data: res, error: rpcErr } = await supabase.rpc('verify_role_password', {
        p_role: role,
        p_password: password.trim(),
      });

      if (rpcErr) throw rpcErr;

      if (res?.success && res.session_token) {
        sound.playSuccess();
        safeStorage.remove(failKey);
        safeStorage.remove(lockoutKey);
        onSuccess(role, res.session_token);
        resetAndClose();
      } else {
        sound.playError();
        const failCount = Number(safeStorage.get(failKey) || 0) + 1;
        safeStorage.set(failKey, String(failCount));

        if (failCount >= 5) {
          safeStorage.set(lockoutKey, String(Date.now() + 300000));
          setLockoutSeconds(300);
          setError('Terlalu banyak percobaan gagal. Dibekukan 5 menit.');
        } else if (failCount >= 3) {
          safeStorage.set(lockoutKey, String(Date.now() + 60000));
          setLockoutSeconds(60);
          setError('Terlalu banyak percobaan gagal. Dibekukan 60 detik.');
        } else {
          setError(res?.message || `Sandi salah! Sisa kesempatan: ${3 - failCount}x.`);
        }
        setPassword('');
      }
    } catch {
      sound.playError();
      setError('Gagal memverifikasi sandi dengan server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!isSuperAdmin && !password.trim()) {
      setError('Masukkan sandi saat ini terlebih dahulu.');
      return;
    }
    if (newPassword.trim().length < 6) {
      setError('Sandi baru minimal 6 karakter.');
      return;
    }

    setError(null);
    setSuccessMsg(null);
    setIsSubmitting(true);

    try {
      const { data: res, error: rpcErr } = await supabase.rpc('update_role_password', {
        p_role: role,
        p_current_password: password.trim(),
        p_new_password: newPassword.trim(),
      });

      if (rpcErr) throw rpcErr;

      if (res?.success && res.session_token) {
        sound.playSuccess();
        onSuccess(role, res.session_token);
        setSuccessMsg('Sandi diperbarui! Perangkat lama otomatis logout.');
        setPassword('');
        setNewPassword('');
        setTimeout(resetAndClose, 1200);
      } else {
        sound.playError();
        setError(res?.message || 'Gagal memperbarui sandi.');
      }
    } catch {
      sound.playError();
      setError('Gagal menghubungi server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
      <div className={`relative w-full max-w-sm bg-white rounded-3xl border-2 p-6 space-y-4 ${meta.border}`}>
        <button
          type="button"
          onClick={() => {
            sound.playPop();
            resetAndClose();
          }}
          className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center space-y-2 pt-1">
          <div className={`w-14 h-14 mx-auto rounded-3xl border-2 flex items-center justify-center shadow-sm ${meta.iconBg}`}>
            <Icon className="w-7 h-7" />
          </div>
          <div>
            <span className={`px-2.5 py-0.5 rounded-md bg-slate-100 text-[10px] font-black uppercase tracking-wider ${meta.accent}`}>
              {mode === 'login' ? `Portal ${meta.badge}` : `Keamanan ${meta.badge}`}
            </span>
            <h3 className="text-lg font-black text-slate-900 mt-1">
              {mode === 'login' ? meta.title : `Ganti Sandi ${meta.badge}`}
            </h3>
            <p className="text-xs font-bold text-slate-500">
              {mode === 'login'
                ? meta.subtitle
                : 'Mengganti sandi otomatis mengeluarkan sesi di perangkat lama.'}
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={lockoutSeconds > 0}
                placeholder="Masukkan sandi..."
                autoFocus
                className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:bg-white focus:border-slate-500 focus:outline-none disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {lockoutSeconds > 0 ? (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-black flex items-center justify-center gap-2">
                <Timer className="w-4 h-4" />
                <span>Tunggu {lockoutSeconds} detik</span>
              </div>
            ) : (
              <TactileButton
                type="submit"
                disabled={isSubmitting || !password.trim()}
                variant="brand"
                className="w-full py-2.5 text-xs font-black"
              >
                <Lock className="w-4 h-4" />
                <span>{isSubmitting ? 'Memverifikasi...' : 'Masuk & Simpan di Perangkat'}</span>
              </TactileButton>
            )}
          </form>
        ) : (
          <form onSubmit={handleChangePassword} className="space-y-3">
            {!isSuperAdmin && (
              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1">
                  Sandi Saat Ini
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan sandi saat ini..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:bg-white focus:border-slate-500 focus:outline-none"
                  required
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1">
                Sandi Baru (min. 6 karakter)
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Masukkan sandi baru..."
                  className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:bg-white focus:border-slate-500 focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={resetAndClose}
                className="flex-1 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black transition-colors cursor-pointer"
              >
                Batal
              </button>
              <TactileButton
                type="submit"
                disabled={isSubmitting || newPassword.trim().length < 6}
                variant="brand"
                className="flex-1 py-2.5 text-xs font-black"
              >
                <span>{isSubmitting ? 'Menyimpan...' : 'Simpan Sandi'}</span>
              </TactileButton>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
