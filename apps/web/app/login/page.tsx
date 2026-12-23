'use client';

import { CircleAlert, Eye, EyeOff, LoaderCircle, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { BrandMark } from '@/components/brand-mark';
import { Field } from '@/components/field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** The one memorable element on this page: a dashed flight path that keeps moving. */
function FlightPath() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 480 320"
      className="pointer-events-none absolute inset-x-0 bottom-0 w-full opacity-90"
      fill="none"
    >
      <path
        d="M-10 300 C 120 300, 150 120, 270 110 S 420 40, 500 20"
        stroke="white"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeDasharray="6 10"
        strokeLinecap="round"
        className="animate-dash-flow"
      />
      <circle cx="64" cy="296" r="6" fill="#fff" fillOpacity="0.9" />
      <circle cx="270" cy="110" r="5" fill="#f0278f" />
      <circle cx="270" cy="110" r="12" fill="#f0278f" fillOpacity="0.25" />
    </svg>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    try {
      const res = await fetch('/api/v1/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      });
      if (res.ok) {
        router.replace('/dashboard');
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? 'Sign-in failed. Try again.');
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    }
    setBusy(false);
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="bg-brand-premium relative hidden flex-col justify-between overflow-hidden p-12 text-white lg:flex">
        <div
          aria-hidden
          className="absolute -right-24 -top-24 size-96 rounded-full bg-primary-light/30 blur-3xl"
        />
        <div className="relative flex items-center gap-3">
          <BrandMark />
          <span className="text-lg font-extrabold tracking-tight">iZhinga Flight CX</span>
        </div>
        <div className="relative flex max-w-md flex-col gap-4">
          <h2 className="text-4xl font-extrabold leading-tight tracking-tight">
            Every journey, looked after.
          </h2>
          <p className="text-base leading-relaxed text-white/75">
            Keep the hotels, cafés, places and packing lists travellers see accurate, and review
            every change your team makes.
          </p>
        </div>
        <p className="relative flex items-center gap-2 text-sm text-white/60">
          <ShieldCheck className="size-4" /> Authorised staff only
        </p>
        <FlightPath />
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="flex w-full max-w-sm flex-col gap-8">
          <div className="flex items-center gap-3 lg:hidden">
            <BrandMark className="bg-brand-premium" />
            <span className="text-lg font-extrabold tracking-tight">iZhinga Flight CX</span>
          </div>
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-extrabold tracking-tight">Welcome back</h1>
            <p className="text-muted-foreground">Sign in to the operations console.</p>
          </div>
          <form onSubmit={onSubmit} className="flex flex-col gap-5">
            <Field label="Email">
              {({ id, invalid }) => (
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id={id}
                    name="email"
                    type="email"
                    required
                    autoComplete="username"
                    aria-invalid={invalid}
                    className="pl-9"
                    placeholder="you@company.com"
                  />
                </div>
              )}
            </Field>
            <Field label="Password">
              {({ id }) => (
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id={id}
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    className="px-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              )}
            </Field>
            {error && (
              <Alert variant="destructive">
                <CircleAlert />
                <span>{error}</span>
              </Alert>
            )}
            <Button type="submit" variant="gradient" size="lg" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </div>
      </section>
    </main>
  );
}
