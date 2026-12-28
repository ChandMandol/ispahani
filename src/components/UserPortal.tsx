import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Fingerprint,
  Home,
  KeyRound,
  LogIn,
  LogOut,
  Menu,
  Pencil,
  Plus,
  QrCode,
  Radio,
  Settings,
  Trash2,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  DynamicTournamentState,
  DynamicTournamentSummary,
  UserProfile,
} from '../types/tournament.ts';
import { toBn } from '../utils/bracket.ts';
import {
  checkBiometricAvailable,
  getPublicTournamentUrl,
  isBiometricLockEnabled,
  isNativeApp,
  listenNativeAuthCallback,
  openNativeGoogleOAuth,
  promptBiometricUnlock,
  setBiometricLockEnabled,
} from '../utils/nativeApp.ts';
import TournamentQrModal from './TournamentQrModal.tsx';

const TOKEN_STORAGE_KEY = 'ispahani_user_token';

export function getStoredUserToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredUserToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

const PRESET_TEAM_COUNTS = [4, 8, 16, 32] as const;

export default function UserPortal({
  mode,
  onNavigate,
}: {
  mode: 'login' | 'dashboard';
  onNavigate: (to: string) => void;
}) {
  const [token, setToken] = useState<string | null>(() => getStoredUserToken());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  // Auth form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Initial password setup after first Google login
  const [initPass, setInitPass] = useState('');
  const [initConfirmPass, setInitConfirmPass] = useState('');
  const [initPassErr, setInitPassErr] = useState<string | null>(null);
  const [initPassBusy, setInitPassBusy] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string>(
    () =>
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_GOOGLE_CLIENT_ID || ''
  );
  const googleBtnRef = useRef<HTMLDivElement>(null);

  // Dashboard
  const [dashTab, setDashTab] = useState<'tournaments' | 'create' | 'profile'>('tournaments');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [myTournaments, setMyTournaments] = useState<DynamicTournamentSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);
  const [qrTournament, setQrTournament] = useState<DynamicTournamentSummary | null>(null);

  // Profile Edit & Password Change
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [passMsg, setPassMsg] = useState<string | null>(null);
  const [passErr, setPassErr] = useState<string | null>(null);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState<boolean>(() => isBiometricLockEnabled());

  useEffect(() => {
    if (!isNativeApp()) return;
    void checkBiometricAvailable().then((ok) => setBiometricSupported(ok));
  }, []);

  // Create tournament form
  const [format, setFormat] = useState<'knockout' | 'group_knockout' | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [venue, setVenue] = useState('');
  const [teamCount, setTeamCount] = useState<number>(8);
  const [groupCount, setGroupCount] = useState<number>(2);
  const [qualifiersPerGroup, setQualifiersPerGroup] = useState<number>(2);
  const [legsPerMatchup, setLegsPerMatchup] = useState<1 | 2>(1);
  const [teamGroups, setTeamGroups] = useState<number[]>(() =>
    Array.from({ length: 32 }, (_, i) => i % 2)
  );
  const [teamNames, setTeamNames] = useState<string[]>(() =>
    Array.from({ length: 16 }, (_, i) => `দল ${i + 1}`)
  );
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const verifySession = useCallback(async (tok: string | null) => {
    setCheckingAuth(true);
    try {
      const res = await fetch('/api/auth/me', {
        headers: tok ? { Authorization: `Bearer ${tok}` } : {},
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        user?: UserProfile | null;
        googleClientId?: string | null;
      };
      if (data.googleClientId) {
        setGoogleClientId(data.googleClientId);
      }
      if (tok && data.user) {
        setUser(data.user);
      } else {
        if (tok) setStoredUserToken(null);
        setToken(null);
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      setAuthBusy(true);
      setAuthError(null);
      try {
        const res = await fetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          user?: UserProfile;
          token?: string;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          setAuthError(data.error || 'Google লগইন সম্পন্ন হয়নি।');
          return;
        }
        setStoredUserToken(data.token);
        setToken(data.token);
        setUser(data.user);
        if (!data.user.needsPasswordSetup) {
          onNavigate('/dashboard');
        }
      } catch {
        setAuthError('সার্ভারের সাথে সংযোগ করা যায়নি।');
      } finally {
        setAuthBusy(false);
      }
    },
    [onNavigate]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const gtoken = params.get('gtoken');
    const gerror = params.get('gerror');
    if (gtoken) {
      setStoredUserToken(gtoken);
      setToken(gtoken);
      window.history.replaceState({}, '', '/login');
    } else if (gerror) {
      setAuthError('Google লগইন সম্পন্ন করা যায়নি।');
      window.history.replaceState({}, '', '/login');
    }
  }, []);

  useEffect(() => {
    return listenNativeAuthCallback(({ token: cbToken, error }) => {
      if (cbToken) {
        setStoredUserToken(cbToken);
        setToken(cbToken);
        setAuthError(null);
      } else if (error) {
        setAuthError('Google লগইন সম্পন্ন করা যায়নি।');
      }
    });
  }, []);

  useEffect(() => {
    if (checkingAuth || user || !googleClientId || isNativeApp()) return;
    const renderBtn = () => {
      const g = (
        window as unknown as {
          google?: {
            accounts?: {
              id?: {
                initialize: (cfg: {
                  client_id: string;
                  callback: (res: { credential?: string }) => void;
                }) => void;
                renderButton: (
                  el: HTMLElement,
                  opts: { theme?: string; size?: string; width?: number; text?: string }
                ) => void;
              };
            };
          };
        }
      ).google;
      if (!g?.accounts?.id || !googleBtnRef.current) return;
      g.accounts.id.initialize({
        client_id: googleClientId,
        callback: (res) => {
          if (res.credential) {
            void handleGoogleCredential(res.credential);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      const btnWidth =
        typeof window !== 'undefined' ? Math.max(240, Math.min(360, window.innerWidth - 72)) : 320;
      g.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_black',
        size: 'large',
        width: btnWidth,
        text: 'continue_with',
      });
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      renderBtn();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderBtn;
    document.head.appendChild(script);
  }, [checkingAuth, user, googleClientId, handleGoogleCredential]);

  const loadMyTournaments = useCallback(async (tok: string) => {
    setLoadingList(true);
    try {
      const res = await fetch('/api/my/tournaments', {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { tournaments: DynamicTournamentSummary[] };
        setMyTournaments(data.tournaments || []);
      } else if (res.status === 401) {
        setStoredUserToken(null);
        setToken(null);
        setUser(null);
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void verifySession(token);
  }, [token, verifySession]);

  useEffect(() => {
    if (user && token && !user.needsPasswordSetup) {
      if (mode === 'login') {
        onNavigate('/dashboard');
      } else {
        void loadMyTournaments(token);
      }
    }
  }, [user, token, mode, onNavigate, loadMyTournaments]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: UserProfile;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setAuthError(data.error || 'লগইন সম্পন্ন করা যায়নি।');
        return;
      }
      setStoredUserToken(data.token);
      setToken(data.token);
      setUser(data.user);
      setPassword('');
      onNavigate('/dashboard');
    } catch {
      setAuthError('সার্ভারের সাথে সংযোগ করা যাচ্ছে না।');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = () => {
    setStoredUserToken(null);
    setToken(null);
    setUser(null);
    setMyTournaments([]);
    onNavigate('/login');
  };

  const handleTeamCountChange = (count: number) => {
    const clamped = Math.max(4, Math.min(32, count));
    setTeamCount(clamped);
    setTeamNames((prev) => {
      if (prev.length >= clamped) return prev;
      const next = [...prev];
      for (let i = prev.length; i < clamped; i++) {
        next.push(`দল ${i + 1}`);
      }
      return next;
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setCreateError(null);
    setCreateBusy(true);
    try {
      const res = await fetch('/api/tournaments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title,
          subtitle,
          venue,
          teamCount,
          teamNames: teamNames.slice(0, teamCount),
          format,
          ...(format === 'group_knockout'
            ? {
                groupCount,
                qualifiersPerGroup,
                legsPerMatchup,
                teamGroupIndices: teamGroups.slice(0, teamCount),
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as DynamicTournamentState & {
        error?: string;
      };
      if (!res.ok || !data.slug) {
        setCreateError(data.error || 'টুর্নামেন্ট তৈরি করা যায়নি।');
        return;
      }
      setDashTab('tournaments');
      setFormat(null);
      setTitle('');
      setSubtitle('');
      setVenue('');
      onNavigate(`/t/${data.slug}/manage`);
    } catch {
      setCreateError('সার্ভারে সমস্যা হয়েছে।');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleDelete = async (slug: string) => {
    if (!token) return;
    const res = await fetch(`/api/tournaments/${slug}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setMyTournaments((prev) => prev.filter((t) => t.slug !== slug));
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="w-9 h-9 rounded-full border-2 border-cyan-400/40 border-t-cyan-300 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center px-3 sm:px-4 py-6 sm:py-10">
        <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#0b1128]/95 p-5 sm:p-8 shadow-2xl space-y-5 sm:space-y-6 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/logo.png"
                alt="KhelaLive"
                className="h-8 w-auto object-contain rounded-md shrink-0"
              />
              <span className="font-bangla-display text-sm font-extrabold text-white tracking-wide">
                KhelaLive
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[32px] px-2.5 rounded-lg border border-white/15 bg-white/[0.05] inline-flex items-center gap-1.5 text-xs text-[#8d97c4] hover:text-white cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              হোম
            </button>
          </div>

          <div>
            <h1 className="font-bangla-display text-2xl font-bold text-white">
              অ্যাকাউন্ট লগইন
            </h1>
            <p className="text-xs sm:text-sm text-[#8d97c4] mt-1">
              লগইন বা Google দিয়ে সাইন ইন করে আপনার টুর্নামেন্ট ও লাইভ স্কোর পরিচালনা করুন।
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-[#8d97c4] mb-1">ইমেইল</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-xs text-[#8d97c4] mb-1">পাসওয়ার্ড</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="কমপক্ষে ৬ অক্ষর"
                className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            {authError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3.5 py-2.5 text-xs text-rose-200">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full min-h-[46px] rounded-xl font-semibold text-sm bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white shadow-lg cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <LogIn className="w-4 h-4" />
              {authBusy ? 'অপেক্ষা করুন...' : 'লগইন করুন'}
            </button>
          </form>

          {googleClientId && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] text-[#8d97c4]">অথবা</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>
              {isNativeApp() ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void openNativeGoogleOAuth()}
                  className="w-full min-h-[46px] rounded-xl border border-white/20 bg-white text-slate-900 font-semibold text-sm inline-flex items-center justify-center gap-2.5 shadow-md hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  Google দিয়ে সাইন ইন করুন
                </button>
              ) : (
                <div ref={googleBtnRef} className="flex justify-center min-h-[44px] overflow-hidden" />
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (user.needsPasswordSetup) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#0b1128]/95 p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="flex items-center justify-between">
            <img
              src="/logo.png"
              alt="KhelaLive"
              className="h-8 w-auto object-contain rounded-md shrink-0"
            />
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 text-xs text-rose-300 hover:text-rose-200 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              লগআউট
            </button>
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[11px] font-semibold text-cyan-300 mb-2">
              {user.email}
            </div>
            <h1 className="font-bangla-display text-2xl font-bold text-white">
              পাসওয়ার্ড সেট করুন
            </h1>
            <p className="text-xs sm:text-sm text-[#8d97c4] mt-1">
              স্বাগতম, {user.name}! ড্যাশবোর্ডে প্রবেশ করার আগে আপনার অ্যাকাউন্টের জন্য একটি পাসওয়ার্ড সেট করুন।
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!token) return;
              if (initPass.length < 6) {
                setInitPassErr('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
                return;
              }
              if (initPass !== initConfirmPass) {
                setInitPassErr('পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।');
                return;
              }
              setInitPassBusy(true);
              setInitPassErr(null);
              try {
                const res = await fetch('/api/auth/set-initial-password', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({
                    password: initPass,
                    confirmPassword: initConfirmPass,
                  }),
                });
                const data = (await res.json().catch(() => ({}))) as {
                  user?: UserProfile;
                  token?: string;
                  error?: string;
                };
                if (!res.ok || !data.token || !data.user) {
                  setInitPassErr(data.error || 'পাসওয়ার্ড সেট করা যায়নি।');
                  return;
                }
                setStoredUserToken(data.token);
                setToken(data.token);
                setUser(data.user);
                setInitPass('');
                setInitConfirmPass('');
                onNavigate('/dashboard');
              } catch {
                setInitPassErr('সার্ভারের সাথে সংযোগ করা যায়নি।');
              } finally {
                setInitPassBusy(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs text-[#8d97c4] mb-1">নতুন পাসওয়ার্ড</label>
              <input
                type="password"
                required
                minLength={6}
                value={initPass}
                onChange={(e) => setInitPass(e.target.value)}
                placeholder="কমপক্ষে ৬ অক্ষর"
                className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-xs text-[#8d97c4] mb-1">কনফার্ম পাসওয়ার্ড</label>
              <input
                type="password"
                required
                minLength={6}
                value={initConfirmPass}
                onChange={(e) => setInitConfirmPass(e.target.value)}
                placeholder="পাসওয়ার্ডটি আবার লিখুন"
                className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            {initPassErr && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3.5 py-2.5 text-xs text-rose-200">
                {initPassErr}
              </div>
            )}

            <button
              type="submit"
              disabled={initPassBusy}
              className="w-full min-h-[46px] rounded-xl font-semibold text-sm bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white shadow-lg cursor-pointer disabled:opacity-50"
            >
              {initPassBusy ? 'সেভ হচ্ছে...' : 'পাসওয়ার্ড সেট করে এগিয়ে যান'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const liveMatchCount = myTournaments.reduce(
    (sum, t) => sum + (t.liveMatches?.length ?? 0),
    0
  );
  const totalTeamsCount = myTournaments.reduce((sum, t) => sum + t.teamCount, 0);

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex flex-col justify-between h-full p-4 space-y-6">
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/10">
          <button
            type="button"
            onClick={() => {
              if (isMobile) setMobileSidebarOpen(false);
              onNavigate('/');
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
          >
            <img
              src="/logo.png"
              alt="KhelaLive"
              className="h-9 w-auto object-contain rounded-lg shrink-0"
            />
            <div className="min-w-0">
              <div className="font-bangla-display text-base font-extrabold text-white leading-tight">
                KhelaLive
              </div>
              <div className="text-[10px] text-cyan-300 font-semibold tracking-wide">
                অর্গানাইজার স্টুডিও
              </div>
            </div>
          </button>
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              className="p-2 rounded-xl bg-white/[0.06] text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Mini Profile in Sidebar */}
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#7c5cff] via-[#ff4fa3] to-[#ffcf4a] p-[2px] shrink-0">
            <div className="w-full h-full rounded-[10px] bg-[#0b1128] grid place-items-center text-sm font-extrabold text-white">
              {user.name.trim().charAt(0).toUpperCase() || 'U'}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{user.name}</div>
            <div className="text-[10px] text-[#8d97c4] truncate">{user.email}</div>
          </div>
        </div>

        {/* Sidebar Navigation */}
        <nav className="flex flex-col gap-1.5">
          {(
            [
              ['tournaments', 'আমার টুর্নামেন্ট', Trophy],
              ['create', 'নতুন টুর্নামেন্ট তৈরি', Plus],
              ['profile', 'প্রোফাইল ও পাসওয়ার্ড', UserCheck],
            ] as const
          ).map(([key, label, Icon]) => {
            const active = dashTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setDashTab(key);
                  if (key === 'profile') {
                    setProfileName(user.name);
                  }
                  if (isMobile) setMobileSidebarOpen(false);
                }}
                className={`min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2.5 text-left cursor-pointer transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white shadow-md'
                    : 'text-[#8d97c4] hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}

          <div className="h-px bg-white/10 my-1.5" />

          <button
            type="button"
            onClick={() => {
              if (isMobile) setMobileSidebarOpen(false);
              onNavigate('/');
            }}
            className="min-h-[40px] px-3.5 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.05] flex items-center gap-2.5 text-left cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-cyan-300 shrink-0" />
            পাবলিক হোম পেজ
          </button>
        </nav>
      </div>

      <button
        type="button"
        onClick={handleLogout}
        className="min-h-[40px] px-3.5 rounded-xl border border-rose-400/25 bg-rose-500/10 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 flex items-center justify-center gap-2 cursor-pointer"
      >
        <LogOut className="w-4 h-4" />
        লগআউট করুন
      </button>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-white/10 bg-[#080d22]/95 sticky top-0 h-screen">
        {sidebarContent(false)}
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-[#060a1a]/92 backdrop-blur-md border-b border-white/10">
        <div className="px-3 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="মেনু খুলুন"
              className="min-h-[36px] min-w-[36px] p-1.5 rounded-xl border border-white/15 bg-white/[0.06] text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <img
              src="/logo.png"
              alt="KhelaLive"
              className="h-7 w-auto object-contain rounded-md shrink-0"
            />
            <span className="font-bangla-display text-sm font-bold text-white truncate">
              ড্যাশবোর্ড
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDashTab(dashTab === 'create' ? 'tournaments' : 'create')}
            className="min-h-[34px] px-3 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {dashTab === 'create' ? 'তালিকা' : 'নতুন তৈরি'}
          </button>
        </div>
      </header>

      {/* Mobile Sidebar Drawer */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileSidebarOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 340, damping: 32 }}
              className="fixed inset-y-0 left-0 w-72 max-w-[82vw] bg-[#080d22] border-r border-white/15 shadow-2xl"
            >
              {sidebarContent(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex-1 min-w-0 max-w-5xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-6 pb-24 lg:pb-16">
        {/* Top Greeting & KPI Cards */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-cyan-300">
              স্বাগতম, {user.name}
            </div>
            <h1 className="font-bangla-display text-xl sm:text-2xl font-extrabold text-white">
              {dashTab === 'tournaments'
                ? 'আমার টুর্নামেন্টসমূহ'
                : dashTab === 'create'
                  ? 'নতুন টুর্নামেন্ট তৈরি করুন'
                  : 'প্রোফাইল ও নিরাপত্তা'}
            </h1>
          </div>
          {dashTab !== 'create' && (
            <button
              type="button"
              onClick={() => setDashTab('create')}
              className="hidden sm:inline-flex min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white items-center gap-2 cursor-pointer shadow-lg hover:opacity-95"
            >
              <Plus className="w-4 h-4" />
              নতুন টুর্নামেন্ট তৈরি
            </button>
          )}
        </div>

        {/* KPI Overview Strip */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          <div className="rounded-2xl border border-white/10 bg-[#0e142d]/90 p-3.5 sm:p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] text-[#8d97c4]">টুর্নামেন্ট</div>
              <div className="text-xl sm:text-2xl font-extrabold text-[#ffcf4a] tabular-nums mt-0.5">
                {toBn(myTournaments.length)}
              </div>
            </div>
            <Trophy className="w-6 h-6 text-[#ffcf4a]/70 hidden sm:block" />
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0e142d]/90 p-3.5 sm:p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] text-[#8d97c4]">মোট দল</div>
              <div className="text-xl sm:text-2xl font-extrabold text-cyan-300 tabular-nums mt-0.5">
                {toBn(totalTeamsCount)}
              </div>
            </div>
            <Users className="w-6 h-6 text-cyan-300/70 hidden sm:block" />
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0e142d]/90 p-3.5 sm:p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] text-[#8d97c4]">লাইভ ম্যাচ</div>
              <div className="text-xl sm:text-2xl font-extrabold text-emerald-300 tabular-nums mt-0.5">
                {toBn(liveMatchCount)}
              </div>
            </div>
            <Radio className="w-6 h-6 text-emerald-300/70 hidden sm:block" />
          </div>
        </div>

        {/* Profile & Security Tab */}
        {dashTab === 'profile' && (
          <section className="rounded-3xl border border-white/12 bg-gradient-to-br from-[#101836]/95 to-[#0b1024]/95 p-5 sm:p-6 shadow-xl space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-[#7c5cff] via-[#ff4fa3] to-[#ffcf4a] p-[2px] shrink-0">
                  <div className="w-full h-full rounded-[14px] bg-[#0b1128] grid place-items-center text-xl sm:text-2xl font-extrabold text-white">
                    {user.name.trim().charAt(0).toUpperCase() || 'U'}
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-semibold text-emerald-300">
                    সক্রিয় অর্গানাইজার প্রোফাইল
                  </div>
                  <h2 className="font-bangla-display text-xl sm:text-2xl font-bold text-white truncate">
                    {user.name}
                  </h2>
                  <p className="text-xs text-[#8d97c4] truncate">{user.email}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setProfileName(user.name);
                    setProfileErr(null);
                    setProfileMsg(null);
                    setEditingProfile((v) => !v);
                    setChangingPassword(false);
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-white/15 bg-white/[0.05] text-xs font-medium text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-cyan-300" />
                  প্রোফাইল এডিট
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentPass('');
                    setNewPass('');
                    setPassErr(null);
                    setPassMsg(null);
                    setChangingPassword((v) => !v);
                    setEditingProfile(false);
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-white/15 bg-white/[0.05] text-xs font-medium text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#ffcf4a]" />
                  পাসওয়ার্ড পরিবর্তন
                </button>
                {isNativeApp() && biometricSupported && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!biometricEnabled) {
                        const verified = await promptBiometricUnlock(
                          'ফিঙ্গারপ্রিন্ট লক চালু করতে যাচাই করুন'
                        );
                        if (!verified) return;
                        setBiometricLockEnabled(true);
                        setBiometricEnabled(true);
                        setPassMsg('ফিঙ্গারপ্রিন্ট অ্যাপ লক চালু হয়েছে।');
                      } else {
                        const verified = await promptBiometricUnlock(
                          'ফিঙ্গারপ্রিন্ট লক বন্ধ করতে যাচাই করুন'
                        );
                        if (!verified) return;
                        setBiometricLockEnabled(false);
                        setBiometricEnabled(false);
                        setPassMsg('ফিঙ্গারপ্রিন্ট অ্যাপ লক বন্ধ করা হয়েছে।');
                      }
                    }}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                      biometricEnabled
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-white/15 bg-white/[0.05] text-white hover:bg-white/10'
                    }`}
                  >
                    <Fingerprint className="w-3.5 h-3.5" />
                    {biometricEnabled ? 'ফিঙ্গারপ্রিন্ট লক: চালু' : 'ফিঙ্গারপ্রিন্ট লক চালু করুন'}
                  </button>
                )}
              </div>
            </div>

          {(profileMsg || passMsg) && (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-2 text-xs text-emerald-200">
              {profileMsg || passMsg}
            </div>
          )}

          {editingProfile && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!token) return;
                setProfileBusy(true);
                setProfileErr(null);
                setProfileMsg(null);
                try {
                  const res = await fetch('/api/auth/profile', {
                    method: 'PUT',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({ name: profileName }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setProfileErr(data?.error || 'আপডেট করা যায়নি।');
                    return;
                  }
                  setUser(data.user);
                  setToken(data.token);
                  setStoredUserToken(data.token);
                  setEditingProfile(false);
                  setProfileMsg('প্রোফাইলের নাম সফলভাবে আপডেট হয়েছে।');
                } catch {
                  setProfileErr('নেটওয়ার্ক সমস্যা।');
                } finally {
                  setProfileBusy(false);
                }
              }}
              className="pt-3 border-t border-white/10 flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-[200px]">
                <label className="block text-[11px] text-[#8d97c4] mb-1">আপনার নাম</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-white/[0.05] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <button
                type="submit"
                disabled={profileBusy}
                className="min-h-[40px] px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 cursor-pointer disabled:opacity-50"
              >
                {profileBusy ? 'সেভ হচ্ছে...' : 'সেভ করুন'}
              </button>
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="min-h-[40px] px-3 rounded-xl text-xs border border-white/15 text-slate-300 cursor-pointer"
              >
                বাতিল
              </button>
              {profileErr && (
                <div className="w-full text-xs text-rose-300">{profileErr}</div>
              )}
            </form>
          )}

          {changingPassword && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!token) return;
                setPassBusy(true);
                setPassErr(null);
                setPassMsg(null);
                try {
                  const res = await fetch('/api/auth/change-password', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      currentPassword: currentPass,
                      newPassword: newPass,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setPassErr(data?.error || 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
                    return;
                  }
                  setChangingPassword(false);
                  setCurrentPass('');
                  setNewPass('');
                  setPassMsg('পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।');
                } catch {
                  setPassErr('নেটওয়ার্ক সমস্যা।');
                } finally {
                  setPassBusy(false);
                }
              }}
              className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 items-end gap-3"
            >
              <div>
                <label className="block text-[11px] text-[#8d97c4] mb-1">বর্তমান পাসওয়ার্ড</label>
                <input
                  type="password"
                  required
                  value={currentPass}
                  onChange={(e) => setCurrentPass(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-white/[0.05] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8d97c4] mb-1">নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-white/[0.05] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={passBusy}
                  className="min-h-[40px] px-4 rounded-xl text-xs font-semibold bg-[#ffcf4a] text-slate-950 cursor-pointer disabled:opacity-50"
                >
                  {passBusy ? 'পরিবর্তন হচ্ছে...' : 'পরিবর্তন করুন'}
                </button>
                <button
                  type="button"
                  onClick={() => setChangingPassword(false)}
                  className="min-h-[40px] px-3 rounded-xl text-xs border border-white/15 text-slate-300 cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
              {passErr && (
                <div className="sm:col-span-3 text-xs text-rose-300">{passErr}</div>
              )}
            </form>
          )}
          </section>
        )}

        {dashTab === 'create' && (
          <form
            onSubmit={handleCreateSubmit}
            className="rounded-2xl border border-cyan-400/25 bg-[#0e142d]/95 p-5 sm:p-6 space-y-5"
          >
            <h2 className="font-bangla-display text-lg font-bold text-white">
              নতুন টুর্নামেন্ট সেটআপ
            </h2>

            {/* Tournament Mode Selector (Only one) */}
            {format === null ? (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#ffcf4a]">
                  টুর্নামেন্ট মোড নির্বাচন করুন (যেকোনো একটি)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFormat('knockout');
                      if (![4, 8, 16, 32].includes(teamCount)) {
                        handleTeamCountChange(8);
                      }
                    }}
                    className="p-4 rounded-xl border text-left cursor-pointer transition-colors bg-white/[0.04] border-white/12 text-[#8d97c4] hover:border-cyan-400/60 hover:text-white"
                  >
                    <div className="text-sm font-bold text-white">🏆 শুধু নকআউট (Knockout)</div>
                    <div className="text-[11px] text-[#8d97c4] mt-0.5">
                      ৪, ৮, ১৬ বা ৩২ দলের সরাসরি নকআউট ব্র্যাকেট
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormat('group_knockout');
                      setGroupCount(2);
                      setQualifiersPerGroup(2);
                    }}
                    className="p-4 rounded-xl border text-left cursor-pointer transition-colors bg-white/[0.04] border-white/12 text-[#8d97c4] hover:border-cyan-400/60 hover:text-white"
                  >
                    <div className="text-sm font-bold text-white">📊 গ্রুপ + নকআউট (Point Table)</div>
                    <div className="text-[11px] text-[#8d97c4] mt-0.5">
                      গ্রুপ পয়েন্ট টেবিল শেষে সেরা দলগুলো নকআউটে যাবে
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-4 py-3">
                <div>
                  <div className="text-sm font-bold text-white">
                    {format === 'knockout'
                      ? '🏆 শুধু নকআউট (Knockout)'
                      : '📊 গ্রুপ + নকআউট (Point Table)'}
                  </div>
                  <div className="text-[11px] text-cyan-200/80">
                    {format === 'knockout'
                      ? '৪, ৮, ১৬ বা ৩২ দলের সরাসরি নকআউট ব্র্যাকেট'
                      : 'গ্রুপ পয়েন্ট টেবিল শেষে সেরা দলগুলো নকআউটে যাবে'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFormat(null)}
                  className="min-h-[34px] px-3 rounded-lg border border-white/20 bg-white/[0.08] text-xs font-semibold text-white hover:bg-white/15 cursor-pointer"
                >
                  মোড পরিবর্তন
                </button>
              </div>
            )}

            {format !== null && (
              <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs text-[#8d97c4] mb-1">টুর্নামেন্টের নাম *</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="যেমন: বিজয় দিবস ফুটবল কাপ-২০২৬"
                  className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8d97c4] mb-1">ভেন্যু</label>
                <input
                  type="text"
                  maxLength={120}
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  placeholder="যেমন: কেন্দ্রীয় মাঠ, ঢাকা"
                  className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-[#8d97c4] mb-1">সাবটাইটেল (ঐচ্ছিক)</label>
                <input
                  type="text"
                  maxLength={120}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="যেমন: নকআউট পর্ব · ১৬ দলের আসর"
                  className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            {format === 'knockout' ? (
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-[#ffcf4a]">
                  দলের সংখ্যা নির্বাচন করুন (৪, ৮, ১৬ অথবা ৩২)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {PRESET_TEAM_COUNTS.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => handleTeamCountChange(cnt)}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-bold border cursor-pointer ${
                        teamCount === cnt
                          ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                          : 'bg-white/[0.05] text-white border-white/15 hover:bg-white/10'
                      }`}
                    >
                      {toBn(cnt)} দল
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-white/[0.04] border border-white/12 p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs text-[#8d97c4] mb-1">মোট দল (৪–৩২)</label>
                    <input
                      type="number"
                      min={4}
                      max={32}
                      value={teamCount}
                      onChange={(e) => {
                        const val = Math.max(4, Math.min(32, Number(e.target.value) || 4));
                        handleTeamCountChange(val);
                        const validGcs = [2, 4, 8].filter((gc) => val >= gc * 2);
                        const nextGc = validGcs.includes(groupCount) ? groupCount : validGcs[0] ?? 2;
                        if (nextGc !== groupCount) {
                          setGroupCount(nextGc);
                          setTeamGroups(Array.from({ length: 32 }, (_, i) => i % nextGc));
                        }
                        const maxQ = Math.max(1, Math.floor(val / nextGc));
                        const validQs = [1, 2, 4].filter(
                          (q) => q <= maxQ && [2, 4, 8, 16, 32].includes(nextGc * q)
                        );
                        if (validQs.length > 0 && !validQs.includes(qualifiersPerGroup)) {
                          setQualifiersPerGroup(validQs[0]);
                        }
                      }}
                      className="w-full min-h-[40px] rounded-xl bg-[#0a0f25] border border-white/15 px-3 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#8d97c4] mb-1">মোট গ্রুপ</label>
                    <select
                      value={groupCount}
                      onChange={(e) => {
                        const gc = Number(e.target.value);
                        setGroupCount(gc);
                        setTeamGroups(Array.from({ length: 32 }, (_, i) => i % gc));
                        const maxQ = Math.max(1, Math.floor(teamCount / gc));
                        const validPower2 = [1, 2, 4].filter(
                          (q) => q <= maxQ && [2, 4, 8, 16, 32].includes(gc * q)
                        );
                        if (validPower2.length > 0 && !validPower2.includes(qualifiersPerGroup)) {
                          setQualifiersPerGroup(validPower2[0]);
                        }
                      }}
                      className="w-full min-h-[40px] rounded-xl bg-[#0a0f25] border border-white/15 px-3 text-sm text-white"
                    >
                      {[2, 4, 8]
                        .filter((gc) => teamCount >= gc * 2)
                        .map((gc) => (
                          <option key={gc} value={gc}>
                            {toBn(gc)} গ্রুপ
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#8d97c4] mb-1">
                      প্রতি গ্রুপ থেকে নকআউটে
                    </label>
                    <select
                      value={qualifiersPerGroup}
                      onChange={(e) => setQualifiersPerGroup(Number(e.target.value))}
                      className="w-full min-h-[40px] rounded-xl bg-[#0a0f25] border border-white/15 px-3 text-sm text-white"
                    >
                      {[1, 2, 4]
                        .filter(
                          (q) =>
                            q <= Math.floor(teamCount / groupCount) &&
                            [2, 4, 8, 16, 32].includes(groupCount * q)
                        )
                        .map((q) => {
                          const tot = groupCount * q;
                          const stageLabel =
                            tot === 2
                              ? 'ফাইনাল'
                              : tot === 4
                                ? 'সেমিফাইনাল'
                                : tot === 8
                                  ? 'কোয়ার্টার'
                                  : `রাউন্ড অব ${toBn(tot)}`;
                          return (
                            <option key={q} value={q}>
                              শীর্ষ {toBn(q)} দল ({toBn(tot)} দল → {stageLabel})
                            </option>
                          );
                        })}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#8d97c4] mb-1">গ্রুপে ম্যাচ</label>
                    <select
                      value={legsPerMatchup}
                      onChange={(e) => setLegsPerMatchup(Number(e.target.value) === 2 ? 2 : 1)}
                      className="w-full min-h-[40px] rounded-xl bg-[#0a0f25] border border-white/15 px-3 text-sm text-white"
                    >
                      <option value={1}>১ বার করে (Single)</option>
                      <option value={2}>২ বার করে (Home-Away)</option>
                    </select>
                  </div>
                </div>
                <div className="text-xs text-cyan-300 bg-cyan-500/10 border border-cyan-400/25 rounded-xl px-3 py-2">
                  {toBn(groupCount)}টি গ্রুপ · সমান ভাগ না হলে একটি গ্রুপে ১টি দল বেশি থাকবে · প্রতিটি গ্রুপ থেকে শীর্ষ {toBn(qualifiersPerGroup)}টি দল (মোট {toBn(groupCount * qualifiersPerGroup)} দল →{' '}
                  {groupCount * qualifiersPerGroup === 2
                    ? 'ফাইনাল'
                    : groupCount * qualifiersPerGroup === 4
                      ? 'সেমিফাইনাল'
                      : groupCount * qualifiersPerGroup === 8
                        ? 'কোয়ার্টার ফাইনাল'
                        : `রাউন্ড অব ${toBn(groupCount * qualifiersPerGroup)}`}
                  ) নকআউট পর্বে যাবে।
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#8d97c4]">
                  দলের নামসমূহ ({toBn(teamCount)}টি দল — পরে ড্যাশবোর্ড থেকেও পরিবর্তন ও লোগো আপলোড করা যাবে)
                </div>
                {format === 'group_knockout' && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {Array.from({ length: groupCount }).map((_, gIdx) => {
                      const cnt = teamGroups
                        .slice(0, teamCount)
                        .filter((g) => g === gIdx).length;
                      const minReq = Math.max(2, qualifiersPerGroup);
                      const ok = cnt >= minReq;
                      return (
                        <span
                          key={gIdx}
                          className={`px-2 py-0.5 rounded-full border ${
                            ok
                              ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                              : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                          }`}
                        >
                          গ্রুপ {String.fromCharCode(65 + gIdx)}: {toBn(cnt)} দল
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {Array.from({ length: teamCount }).map((_, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={80}
                      value={teamNames[idx] ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTeamNames((prev) => {
                          const copy = [...prev];
                          copy[idx] = val;
                          return copy;
                        });
                      }}
                      placeholder={`দল ${toBn(idx + 1)}`}
                      className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-white/[0.05] border border-white/12 px-3 text-xs sm:text-sm text-white focus:outline-none focus:border-cyan-400"
                    />
                    {format === 'group_knockout' && (
                      <select
                        value={teamGroups[idx] ?? idx % groupCount}
                        onChange={(e) => {
                          const gVal = Number(e.target.value);
                          setTeamGroups((prev) => {
                            const copy = [...prev];
                            copy[idx] = gVal;
                            return copy;
                          });
                        }}
                        className="min-h-[40px] rounded-xl bg-[#0a0f25] border border-white/15 px-2 text-xs text-cyan-300 font-semibold shrink-0"
                      >
                        {Array.from({ length: groupCount }).map((_, gIdx) => (
                          <option key={gIdx} value={gIdx}>
                            গ্রুপ {String.fromCharCode(65 + gIdx)}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {createError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3.5 py-2.5 text-xs text-rose-200">
                {createError}
              </div>
            )}

            <button
              type="submit"
              disabled={createBusy}
              className="min-h-[44px] px-6 py-2 rounded-xl text-sm font-semibold bg-[#b6ff3b] text-slate-950 cursor-pointer disabled:opacity-50"
            >
              {createBusy ? 'তৈরি হচ্ছে...' : 'টুর্নামেন্ট তৈরি করুন'}
            </button>
              </>
            )}
          </form>
        )}

        {dashTab === 'tournaments' && (loadingList ? (
          <div className="py-12 text-center text-sm text-[#8d97c4]">লোড হচ্ছে...</div>
        ) : myTournaments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.03] p-10 text-center space-y-3">
            <Users className="w-8 h-8 text-[#8d97c4] mx-auto" />
            <div className="text-sm text-slate-200">এখনো কোনো টুর্নামেন্ট তৈরি করা হয়নি।</div>
            <button
              type="button"
              onClick={() => setDashTab('create')}
              className="min-h-[40px] px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 cursor-pointer"
            >
              প্রথম টুর্নামেন্ট তৈরি করুন
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {myTournaments.map((t) => (
              <div
                key={t.id}
                className="rounded-2xl border border-white/12 bg-[#0e142d]/90 hover:border-cyan-400/35 transition-colors p-5 flex flex-col justify-between gap-4 shadow-lg"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-[11px] font-semibold text-[#ffcf4a]">
                        {toBn(t.teamCount)} দল
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-[10px] font-semibold text-cyan-200">
                        {t.format === 'group_knockout' ? 'গ্রুপ + নকআউট' : 'নকআউট'}
                      </span>
                      {t.ownerId !== user.id && (
                        <span className="px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/30 text-[10px] font-semibold text-violet-200">
                          কো-অর্গানাইজার
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setQrTournament(t)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#a3e635]/15 border border-[#a3e635]/35 text-[11px] font-semibold text-[#a3e635] hover:bg-[#a3e635]/25 cursor-pointer"
                        title="QR কোড দেখুন"
                      >
                        <QrCode className="w-3 h-3" />
                        QR
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const url = getPublicTournamentUrl(t.slug);
                          navigator.clipboard?.writeText(url).catch(() => {});
                          setCopiedSlug(t.slug);
                          setTimeout(() => setCopiedSlug(null), 2000);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/12 text-[11px] text-cyan-300 hover:bg-white/10 cursor-pointer"
                      >
                        {copiedSlug === t.slug ? (
                          <>
                            <Check className="w-3 h-3 text-[#b6ff3b]" />
                            কপি হয়েছে
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            লিংক কপি
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <h3 className="font-bangla-display text-lg font-bold text-white">{t.title}</h3>
                  <p className="text-xs text-[#8d97c4]">{t.venue}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => onNavigate(`/t/${t.slug}/manage`)}
                    className="min-h-[38px] px-3.5 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    ম্যানেজ ও স্কোর
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/t/${t.slug}`)}
                    className="min-h-[38px] px-3.5 rounded-xl text-xs font-semibold border border-white/15 bg-white/[0.06] text-white inline-flex items-center gap-1.5 cursor-pointer hover:bg-white/10"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    পাবলিক ভিউ
                  </button>
                  {t.ownerId === user.id && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDeleteSlug((prev) => (prev === t.slug ? null : t.slug))
                      }
                      className="ml-auto min-h-[38px] px-3 rounded-xl text-xs text-rose-300 border border-rose-400/20 hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer"
                      title="মুছে ফেলুন"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {confirmDeleteSlug === t.slug && t.ownerId === user.id && (
                  <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-rose-200">
                      এই টুর্নামেন্টটি চিরতরে মুছে ফেলতে চান?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          setConfirmDeleteSlug(null);
                          await handleDelete(t.slug);
                        }}
                        className="min-h-[32px] px-3 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600 cursor-pointer"
                      >
                        হ্যাঁ, মুছুন
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSlug(null)}
                        className="min-h-[32px] px-2.5 rounded-lg text-xs border border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/10 cursor-pointer"
                      >
                        বাতিল
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </main>

      {qrTournament && (
        <TournamentQrModal
          slug={qrTournament.slug}
          title={qrTournament.title}
          venue={qrTournament.venue}
          url={getPublicTournamentUrl(qrTournament.slug)}
          onClose={() => setQrTournament(null)}
        />
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="ড্যাশবোর্ড মোবাইল নেভিগেশন"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#080d22]/95 backdrop-blur-xl border-t border-white/12 pb-[env(safe-area-inset-bottom,0px)]"
      >
        <div className="grid grid-cols-4 h-14">
          {(
            [
              ['tournaments', 'টুর্নামেন্ট', Trophy],
              ['create', 'তৈরি করুন', Plus],
              ['profile', 'প্রোফাইল', UserCheck],
            ] as const
          ).map(([key, label, Icon]) => {
            const active = dashTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setDashTab(key);
                  if (key === 'profile') setProfileName(user.name);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold active:scale-95 transition-transform cursor-pointer ${
                  active ? 'text-cyan-300' : 'text-[#8d97c4]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[#ffcf4a] active:scale-95 transition-transform cursor-pointer"
          >
            <Home className="w-4 h-4" />
            হোম
          </button>
        </div>
      </nav>
    </div>
  );
}
