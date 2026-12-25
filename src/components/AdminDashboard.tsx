import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Lock,
  LogOut,
  RotateCcw,
  Shield,
  Trash2,
} from 'lucide-react';
import type { AuthStatusResponse, DynamicTournamentSummary } from '../types/tournament.ts';
import { toBn } from '../utils/bracket.ts';

type AdminTab = 'super' | 'security';

export default function AdminDashboard({
  onNavigatePublic,
}: {
  onNavigatePublic: () => void;
}) {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<AdminTab>('super');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [superData, setSuperData] = useState<{
    stats: { totalUsers: number; totalTournaments: number; totalLiveMatches: number };
    users: Array<{
      id: string;
      name: string;
      email: string;
      tournamentCount: number;
      createdAt: string;
    }>;
    tournaments: DynamicTournamentSummary[];
  } | null>(null);

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchAuthStatus = useCallback(async (currentToken: string | null) => {
    const res = await fetch('/api/admin/auth/status', {
      cache: 'no-store',
      headers: currentToken ? { Authorization: `Bearer ${currentToken}` } : {},
    });
    if (res.ok) {
      const data = (await res.json()) as AuthStatusResponse;
      setAuthStatus(data);
    }
  }, []);

  const fetchSuperOverview = useCallback(async (tok: string | null) => {
    if (!tok) return;
    const res = await fetch('/api/admin/super/overview', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${tok}` },
    });
    if (res.ok) {
      setSuperData(await res.json());
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus(token);
  }, [fetchAuthStatus, token]);

  useEffect(() => {
    if (authStatus?.authenticated) {
      fetchSuperOverview(token);
    }
  }, [authStatus?.authenticated, fetchSuperOverview, token]);

  const apiCall = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> | undefined),
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setToken(null);
        setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
        throw new Error(data.error || 'সেশন শেষ হয়েছে। আবার লগইন করুন।');
      }
      if (!res.ok) {
        throw new Error(data.error || 'সার্ভারে সমস্যা হয়েছে।');
      }
      return data;
    },
    [token]
  );

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!authStatus) return;

    if (authStatus.needsSetup) {
      if (password.length < 6) {
        setAuthError('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
        return;
      }
      if (password !== confirmPassword) {
        setAuthError('দুটি পাসওয়ার্ড মেলেনি।');
        return;
      }
    }

    setAuthLoading(true);
    try {
      const endpoint = authStatus.needsSetup
        ? '/api/admin/auth/claim'
        : '/api/admin/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data.error || 'লগইন করা যায়নি।');
        return;
      }
      setToken(data.token);
      setAuthStatus({
        needsSetup: false,
        authenticated: true,
        envManaged: Boolean(data.envManaged),
      });
      setPassword('');
      setConfirmPassword('');
    } catch {
      setAuthError('সার্ভারের সাথে সংযোগ করা যাচ্ছে না।');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      if (token) {
        await fetch('/api/admin/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } finally {
      setToken(null);
      setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiCall('/api/admin/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
      });
      setCurPw('');
      setNewPw('');
      showToast('ok', 'পাসওয়ার্ড পরিবর্তন হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'পাসওয়ার্ড পরিবর্তন হয়নি');
    }
  };

  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-full border-2 border-cyan-400/40 border-t-cyan-300 animate-spin mx-auto" />
          <p className="text-sm text-[#8d97c4]">অ্যাডমিন প্যানেল লোড হচ্ছে…</p>
        </div>
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-3xl bg-[#0b1026]/95 border border-white/15 p-6 sm:p-8 shadow-2xl">
          <div className="text-center space-y-2 mb-6">
            <img
              src="/logo.png"
              alt="KhelaLive"
              className="h-12 w-auto object-contain rounded-xl mx-auto"
            />
            <h1 className="font-bangla-display text-2xl font-bold text-white">
              {authStatus.envRequired
                ? 'অ্যাডমিন কনফিগারেশন প্রয়োজন'
                : authStatus.needsSetup
                  ? 'অ্যাডমিন পাসওয়ার্ড সেট করুন'
                  : 'KhelaLive সুপার অ্যাডমিন লগইন'}
            </h1>
            <p className="text-sm text-[#8d97c4]">
              {authStatus.envRequired
                ? 'Vercel Project Settings -> Environment Variables-এ ADMIN_PASSWORD সেট করে তারপর ডিপ্লয় করুন।'
                : authStatus.needsSetup
                  ? 'প্রথমবার প্রবেশের জন্য একটি শক্তিশালী অ্যাডমিন পাসওয়ার্ড তৈরি করুন।'
                  : 'সব ইউজার ও টুর্নামেন্ট পরিচালনা করতে পাসওয়ার্ড দিন।'}
            </p>
          </div>

          {authStatus.envRequired ? (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-4 py-3 text-sm text-amber-200 text-center">
              Vercel Environment Variable-এ <code className="font-mono">ADMIN_PASSWORD</code> যোগ করা হয়নি।
            </div>
          ) : (
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div>
                <label className="block text-xs text-[#8d97c4] mb-1.5">অ্যাডমিন পাসওয়ার্ড</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={authStatus.needsSetup ? 6 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="পাসওয়ার্ড লিখুন"
                    className="w-full min-h-[48px] rounded-xl bg-white/[0.06] border border-white/15 pl-4 pr-12 text-sm text-white focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-[#8d97c4] hover:text-white cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {authStatus.needsSetup && (
                <div>
                  <label className="block text-xs text-[#8d97c4] mb-1.5">
                    পাসওয়ার্ড নিশ্চিত করুন
                  </label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="পুনরায় পাসওয়ার্ড লিখুন"
                    className="w-full min-h-[48px] rounded-xl bg-white/[0.06] border border-white/15 px-4 text-sm text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
              )}

              {authError && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3.5 py-2.5 text-sm text-rose-200">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white font-semibold text-sm hover:opacity-95 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                {authLoading
                  ? 'অপেক্ষা করুন…'
                  : authStatus.needsSetup
                    ? 'পাসওয়ার্ড সেট করে প্রবেশ করুন'
                    : 'লগইন করুন'}
              </button>
            </form>
          )}

          <div className="mt-5 pt-4 border-t border-white/10 text-center">
            <button
              type="button"
              onClick={onNavigatePublic}
              className="text-xs text-[#8d97c4] hover:text-white underline-offset-4 hover:underline cursor-pointer"
            >
              হোম পেজে ফিরে যান
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTab; label: string; shortLabel: string; icon: typeof Globe }[] = [
    { id: 'super', label: 'KhelaLive কন্ট্রোল', shortLabel: 'KhelaLive', icon: Globe },
    { id: 'security', label: 'সুরক্ষা ও পাসওয়ার্ড', shortLabel: 'সুরক্ষা', icon: Shield },
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0b1026]/95 border-r border-white/10 p-5">
        <div className="flex items-center gap-3 pb-5 border-b border-white/10">
          <img
            src="/logo.png"
            alt="KhelaLive"
            className="h-10 w-auto object-contain rounded-xl shrink-0"
          />
          <div className="min-w-0">
            <div className="font-bangla-display text-sm font-bold text-white truncate">
              সুপার অ্যাডমিন
            </div>
            <div className="text-xs text-[#8d97c4] truncate">KhelaLive কন্ট্রোল</div>
          </div>
        </div>

        <nav className="flex-1 py-5 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#7c5cff]/30 to-[#ff4fa3]/20 text-white border border-white/15'
                    : 'text-[#8d97c4] hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-white/10 space-y-2">
          <button
            type="button"
            onClick={onNavigatePublic}
            className="w-full min-h-[42px] px-3.5 rounded-xl text-xs font-medium border border-white/15 text-white hover:bg-white/[0.06] cursor-pointer"
          >
            হোম পেজ দেখুন
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[42px] px-3.5 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/10 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            লগআউট
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-[#0b1026]/95 backdrop-blur-md border-b border-white/10 px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/logo.png"
            alt="KhelaLive"
            className="h-8 w-auto object-contain rounded-lg shrink-0"
          />
          <span className="font-bangla-display text-sm font-bold text-white truncate">
            KhelaLive সুপার অ্যাডমিন
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onNavigatePublic}
            className="min-h-[36px] px-2.5 rounded-lg text-xs border border-white/15 text-white cursor-pointer"
          >
            হোম
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="লগআউট"
            className="min-h-[36px] px-2.5 rounded-lg text-xs border border-rose-400/25 text-rose-300 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 pb-24 lg:pb-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-6">
          {toast && (
            <div
              role="status"
              className={`fixed top-4 right-4 z-50 rounded-xl px-4 py-2.5 text-sm font-medium shadow-xl border ${
                toast.type === 'ok'
                  ? 'bg-emerald-950/95 border-emerald-400/40 text-emerald-200'
                  : 'bg-rose-950/95 border-rose-400/40 text-rose-200'
              }`}
            >
              {toast.text}
            </div>
          )}

          {tab === 'super' && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bangla-display text-xl font-bold text-white">
                    KhelaLive সুপার অ্যাডমিন কন্ট্রোল
                  </h2>
                  <p className="text-xs text-[#8d97c4]">
                    প্ল্যাটফর্মের সব ইউজার এবং তাদের তৈরি করা সব টুর্নামেন্ট এখান থেকে নিয়ন্ত্রণ করুন।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fetchSuperOverview(token)}
                  className="min-h-[38px] px-3.5 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-semibold text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  রিফ্রেশ
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4">
                  <div className="text-xs text-[#8d97c4]">মোট ইউজার</div>
                  <div className="font-bangla-display text-2xl font-bold text-white mt-1 tabular-nums">
                    {toBn(superData?.stats.totalUsers ?? 0)}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4">
                  <div className="text-xs text-[#8d97c4]">মোট টুর্নামেন্ট</div>
                  <div className="font-bangla-display text-2xl font-bold text-[#ffcf4a] mt-1 tabular-nums">
                    {toBn(superData?.stats.totalTournaments ?? 0)}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4">
                  <div className="text-xs text-[#8d97c4]">চলমান লাইভ ম্যাচ</div>
                  <div className="font-bangla-display text-2xl font-bold text-emerald-300 mt-1 tabular-nums">
                    {toBn(superData?.stats.totalLiveMatches ?? 0)}
                  </div>
                </div>
              </div>

              {/* All User Tournaments */}
              <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-3">
                <h3 className="font-bangla-display text-base font-bold text-white">
                  সব টুর্নামেন্ট ({toBn(superData?.tournaments.length ?? 0)})
                </h3>
                {!superData || superData.tournaments.length === 0 ? (
                  <p className="text-xs text-[#8d97c4]">কোনো টুর্নামেন্ট পাওয়া যায়নি।</p>
                ) : (
                  <div className="space-y-2">
                    {superData.tournaments.map((t) => (
                      <div
                        key={t.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/10 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {t.title}{' '}
                            <span className="text-[#ffcf4a] ml-1">({toBn(t.teamCount)} দল)</span>
                          </div>
                          <div className="text-[11px] text-[#8d97c4]">
                            আয়োজক: {t.ownerName} · /t/{t.slug}
                            {(t.liveMatches?.length ?? 0) > 0 && (
                              <span className="ml-2 text-emerald-300 font-semibold">
                                · 🔴 লাইভ ({toBn(t.liveMatches!.length)})
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={`/t/${t.slug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[34px] px-3 rounded-lg bg-cyan-400/15 border border-cyan-400/30 text-cyan-200 inline-flex items-center gap-1 font-semibold"
                          >
                            <ExternalLink className="w-3 h-3" />
                            দেখুন
                          </a>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiCall(`/api/admin/super/tournaments/${t.slug}`, {
                                  method: 'DELETE',
                                });
                                showToast('ok', `"${t.title}" ডিলিট হয়েছে`);
                                await fetchSuperOverview(token);
                              } catch (err) {
                                showToast(
                                  'err',
                                  err instanceof Error ? err.message : 'ডিলিট করা যায়নি'
                                );
                              }
                            }}
                            className="min-h-[34px] px-3 rounded-lg border border-rose-400/25 text-rose-300 hover:bg-rose-500/15 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            ডিলিট
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* All Registered Users */}
              <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-3">
                <h3 className="font-bangla-display text-base font-bold text-white">
                  সব ইউজার ({toBn(superData?.users.length ?? 0)})
                </h3>
                {!superData || superData.users.length === 0 ? (
                  <p className="text-xs text-[#8d97c4]">কোনো ইউজার পাওয়া যায়নি।</p>
                ) : (
                  <div className="space-y-2">
                    {superData.users.map((u) => (
                      <div
                        key={u.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/10 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{u.name}</div>
                          <div className="text-[11px] text-[#8d97c4]">
                            {u.email} · টুর্নামেন্ট: {toBn(u.tournamentCount)}টি
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiCall(`/api/admin/super/users/${u.id}`, {
                                method: 'DELETE',
                              });
                              showToast('ok', `ইউজার "${u.name}" ডিলিট হয়েছে`);
                              await fetchSuperOverview(token);
                            } catch (err) {
                              showToast(
                                'err',
                                err instanceof Error ? err.message : 'ডিলিট করা যায়নি'
                              );
                            }
                          }}
                          className="min-h-[34px] px-3 rounded-lg border border-rose-400/25 text-rose-300 hover:bg-rose-500/15 inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                          ইউজার ডিলিট
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {tab === 'security' && (
            <section className="space-y-5">
              <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-4">
                <h2 className="font-bangla-display text-lg font-bold text-white flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-cyan-300" />
                  অ্যাডমিন পাসওয়ার্ড পরিবর্তন
                </h2>
                {authStatus.envManaged ? (
                  <p className="text-sm text-[#8d97c4]">
                    বর্তমানে অ্যাডমিন পাসওয়ার্ড সার্ভারের ADMIN_PASSWORD কনফিগারেশন থেকে পরিচালিত হচ্ছে। পাসওয়ার্ড বদলাতে চাইলে সার্ভার সিক্রেট আপডেট করুন।
                  </p>
                ) : (
                  <form onSubmit={handleChangePassword} className="space-y-3.5 max-w-md">
                    <div>
                      <label className="block text-xs text-[#8d97c4] mb-1">বর্তমান পাসওয়ার্ড</label>
                      <input
                        type="password"
                        required
                        value={curPw}
                        onChange={(e) => setCurPw(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#8d97c4] mb-1">
                        নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={newPw}
                        onChange={(e) => setNewPw(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white cursor-pointer"
                    >
                      পাসওয়ার্ড পরিবর্তন করুন
                    </button>
                  </form>
                )}
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="অ্যাডমিন নেভিগেশন"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0b1026]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-2 h-16"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer ${
                active ? 'text-[#22d3ee]' : 'text-[#8d97c4]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
