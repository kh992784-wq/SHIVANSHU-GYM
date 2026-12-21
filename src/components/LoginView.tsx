import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { ApiError, apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser, SessionMeta } from '../types';

export function LoginView({
  onSuccess,
}: {
  onSuccess: (user: AuthUser, meta: SessionMeta) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        token: string;
        user: AuthUser;
        meta: SessionMeta;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setAuthToken(res.token);
      onSuccess(res.user, res.meta);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left dark brand panel */}
      <div className="bg-slate-900 text-white lg:w-[44%] flex flex-col justify-between p-8 sm:p-12 lg:p-16">
        <div>
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-sm tracking-tight">
              SF
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight leading-tight">Shivanshu Fitness</p>
              <p className="text-xs text-slate-400">Gym Management System</p>
            </div>
          </div>

          <h1 className="mt-12 lg:mt-20 text-3xl sm:text-4xl font-semibold tracking-tight leading-tight text-balance">
            Daily gym operations, memberships, and revenue in one calm workspace.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed max-w-md">
            Built for Indian fitness centers with INR fee ledgers, Asia/Kolkata (IST) daily check-ins, 7-day renewal tracking, and role-based access control.
          </p>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-800 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-blue-400" />
            Server-verified Admin & Staff roles
          </span>
          <span aria-hidden="true">·</span>
          <span>INR (₹)</span>
          <span aria-hidden="true">·</span>
          <span>IST (Asia/Kolkata)</span>
        </div>
      </div>

      {/* Right clean login form */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Lock className="h-3.5 w-3.5 text-slate-400" />
            <span>Authorized personnel sign in</span>
          </div>
          <h2 className="mt-2 text-2xl font-semibold text-slate-900 tracking-tight">Welcome back</h2>
          <p className="mt-1 text-sm text-slate-500">
            Sign in with your administrator or reception staff credentials.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {error}
              </div>
            )}

            <div>
              <label htmlFor="login-username" className="block text-sm font-medium text-slate-700">
                Username
              </label>
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                required
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors disabled:opacity-60"
            >
              {submitting ? 'Signing in…' : 'Sign In'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100">
            <p className="text-xs font-medium text-slate-500">Demo workspace accounts</p>
            <div className="mt-2.5 grid grid-cols-2 gap-3 text-xs">
              <button
                type="button"
                onClick={() => {
                  setUsername('admin');
                  setPassword('Admin@123');
                  setError(null);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left hover:bg-slate-100 transition-colors"
              >
                <p className="font-semibold text-slate-800">Administrator</p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-500">admin / Admin@123</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUsername('reception');
                  setPassword('Staff@123');
                  setError(null);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left hover:bg-slate-100 transition-colors"
              >
                <p className="font-semibold text-slate-800">Reception Staff</p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-500">reception / Staff@123</p>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
