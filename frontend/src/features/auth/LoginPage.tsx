import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Eye, EyeOff, Lock, Mail, Store } from 'lucide-react';
import { authApi } from '@/api/endpoints';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

const loginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid.'),
  password: z.string().min(1, 'Password wajib diisi.'),
});

export function LoginPage() {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const setSession = useAuthStore((s) => s.setSession);
  const toast = useUiStore((s) => s.toast);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState('');

  if (token) {
    return <Navigate to="/pos" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFieldErrors({});

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errs = parsed.error.flatten().fieldErrors;
      setFieldErrors({ email: errs.email?.[0], password: errs.password?.[0] });
      return;
    }

    setLoading(true);
    try {
      const res = await authApi.login({
        email: parsed.data.email,
        password: parsed.data.password,
        device_name: 'glaeze-pos-spa',
      });

      setSession({
        token: res.data.token,
        user: res.data.user,
        activeBranchId: res.data.active_branch_id,
        availableBranches: res.data.available_branches,
      });

      toast({
        type: 'success',
        title: `Selamat datang, ${res.data.user.name}`,
        message: 'Siap melayani pesanan GLÆZE Burger.',
      });

      navigate(res.data.user.role === 'kitchen' ? '/kds' : '/pos', { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal masuk. Periksa email & password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] w-full items-center justify-center bg-[#F8FAFC] p-4">
      <div className="w-full max-w-[420px] rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-7 flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#0A56C8] p-1">
            <img
              src="/spa/brand/glaeze-logo-mark.png"
              alt="Glaeze Burger"
              className="h-full w-full object-contain"
            />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">Glaeze Burger</h1>
            <p className="flex items-center gap-1 text-xs font-medium text-[#64748B]">
              <Store className="h-3.5 w-3.5" />
              Sistem Kasir &amp; Layar Dapur
            </p>
          </div>
        </div>

        <div className="mb-5">
          <h2 className="text-base font-semibold text-[#0F172A]">Masuk ke Akun Staff</h2>
          <p className="mt-1 text-xs text-[#64748B]">
            Gunakan akun kasir, dapur, atau owner yang terdaftar.
          </p>
        </div>

        {formError && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            id="email"
            type="email"
            label="Email"
            autoComplete="email"
            placeholder="nama@glaezeburger.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
            leftIcon={<Mail className="h-4 w-4" />}
          />

          <div>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                label="Password"
                autoComplete="current-password"
                placeholder="Masukkan password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                error={fieldErrors.password}
                leftIcon={<Lock className="h-4 w-4" />}
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="absolute right-2 top-[30px] flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#E2E8F0]/60"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <Button type="submit" size="lg" className="w-full" loading={loading}>
            Masuk ke Kasir
          </Button>
        </form>

        <p className="mt-6 text-center text-[11px] text-[#94A3B8]">
          Street Smash Burger • Mode Offline-First Siap
        </p>
      </div>
    </div>
  );
}
