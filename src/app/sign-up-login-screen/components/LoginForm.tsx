'use client';

import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, LogIn, AlertCircle, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { LocationChoice, LocationSelectionRequiredError, useAuth } from '@/contexts/AuthContext';

interface LoginFormValues {
  email: string;
  password: string;
  rememberMe: boolean;
}

function getAuthErrorMessage(err: unknown): string {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address or username.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact your administrator.';
    case 'auth/too-many-requests':
      return 'Too many failed sign-in attempts. Please wait a few minutes and try again.';
    case 'auth/configuration-not-found':
      return 'Firebase Email/Password authentication is not enabled yet.';
    case 'auth/network-request-failed':
      return 'Network error while contacting authentication service. Check your connection.';
    default:
      return err instanceof Error ? err.message : 'Unable to sign in. Please try again.';
  }
}

export default function LoginForm() {
  const router = useRouter();
  const { user, ready, loginWithEmail, sendPasswordReset } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [locationChoices, setLocationChoices] = useState<LocationChoice[] | null>(null);
  const [selectedOutletId, setSelectedOutletId] = useState('');

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<LoginFormValues>({
    defaultValues: { email: '', password: '', rememberMe: true },
  });

  useEffect(() => {
    if (ready && user) {
      router.replace('/');
    }
  }, [ready, user, router]);

  const onSubmit = async (data: LoginFormValues) => {
    setIsLoading(true);
    setLoginError('');
    try {
      const signedInUser = await loginWithEmail(
        data.email,
        data.password,
        data.rememberMe,
        locationChoices ? selectedOutletId || locationChoices[0]?.id : undefined
      );
      setLocationChoices(null);
      toast.success(`Welcome back, ${signedInUser.name}! Signed in as ${signedInUser.role}`);
      router.replace('/');
    } catch (err) {
      if (err instanceof LocationSelectionRequiredError) {
        setLocationChoices(err.choices);
        setSelectedOutletId(err.choices[0]?.id ?? '');
      } else {
        setLoginError(getAuthErrorMessage(err));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const email = getValues('email').trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setLoginError('Enter your account email address first, then click "Forgot password?".');
      return;
    }
    setIsResetting(true);
    setLoginError('');
    try {
      await sendPasswordReset(email);
      toast.success(`Password reset email sent to ${email}`);
    } catch (err) {
      setLoginError(getAuthErrorMessage(err));
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center p-8 lg:p-12">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-2 mb-8 lg:hidden">
          <div
            className="rounded-lg flex items-center justify-center font-bold text-white"
            style={{ width: 36, height: 36, background: 'var(--primary)', fontSize: 16 }}
          >
            M
          </div>
          <span className="font-bold" style={{ fontSize: 18, color: 'var(--foreground)' }}>
            MadrasOps
          </span>
        </div>

        <div className="mb-8">
          <h2 className="page-title" style={{ fontSize: 26 }}>
            Sign in to MadrasOps
          </h2>
          <p style={{ fontSize: 14, color: 'var(--muted-foreground)', marginTop: 6 }}>
            Role-based operations portal for Madras Flavours Kitchens &amp; Restaurants
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
          <div>
            <label
              htmlFor="login-email"
              className="label-text block mb-1.5"
              style={{ fontSize: 13, fontWeight: 500 }}
            >
              Email address or Username
            </label>
            <input
              id="login-email"
              type="text"
              autoComplete="username"
              className="input-field"
              placeholder="restaurant@email.com or admin"
              {...register('email', {
                required: 'Email or username is required',
              })}
            />
            {errors.email && (
              <p className="flex items-center gap-1 mt-1.5" style={{ fontSize: 12, color: 'var(--primary)' }}>
                <AlertCircle size={12} /> {errors.email.message}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="login-password"
                className="label-text"
                style={{ fontSize: 13, fontWeight: 500 }}
              >
                Password
              </label>
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={isResetting}
                className="text-xs cursor-pointer bg-transparent border-0 p-0"
                style={{ color: 'var(--primary)', fontSize: 12 }}
              >
                {isResetting ? 'Sending reset…' : 'Forgot password?'}
              </button>
            </div>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                className="input-field pr-10"
                placeholder="Enter your password"
                {...register('password', {
                  required: 'Password is required',
                })}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--muted-foreground)', background: 'none', border: 'none', cursor: 'pointer' }}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {errors.password && (
              <p className="flex items-center gap-1 mt-1.5" style={{ fontSize: 12, color: 'var(--primary)' }}>
                <AlertCircle size={12} /> {errors.password.message}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              id="login-remember"
              type="checkbox"
              className="rounded"
              style={{ accentColor: 'var(--primary)', width: 15, height: 15 }}
              {...register('rememberMe')}
            />
            <label htmlFor="login-remember" style={{ fontSize: 13, color: 'var(--muted-foreground)', cursor: 'pointer' }}>
              Keep me signed in on this device
            </label>
          </div>

          {locationChoices && locationChoices.length > 0 && (
            <div className="rounded-lg p-3.5" style={{ background: '#F9FAFB', border: '1px solid var(--border)' }}>
              <label
                htmlFor="login-outlet"
                className="label-text flex items-center gap-1.5 mb-2"
                style={{ fontSize: 12.5, fontWeight: 600 }}
              >
                <MapPin size={14} style={{ color: 'var(--primary)' }} /> Select Restaurant Outlet to Sign In
              </label>
              <select
                id="login-outlet"
                className="input-field"
                value={selectedOutletId}
                onChange={(e) => setSelectedOutletId(e.target.value)}
              >
                {locationChoices.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}

          {loginError && (
            <div
              className="flex items-start gap-2 rounded-lg p-3"
              style={{ background: '#FEF2F2', border: '1px solid #FECACA' }}
            >
              <AlertCircle size={15} className="shrink-0" style={{ color: 'var(--primary)', marginTop: 1 }} />
              <p style={{ fontSize: 13, color: '#991B1B', lineHeight: 1.4 }}>{loginError}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="btn-primary w-full justify-center"
            style={{ padding: '11px 16px', fontSize: 14, opacity: isLoading ? 0.7 : 1 }}
          >
            {isLoading ? (
              <>
                <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Signing in…
              </>
            ) : (
              <>
                <LogIn size={16} />
                Sign in
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center" style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
          Sign in with your restaurant or Central Kitchen email &amp; password.
        </p>
      </div>
    </div>
  );
}
