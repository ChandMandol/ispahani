import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  Calendar,
  ExternalLink,
  Home,
  LayoutDashboard,
  LogIn,
  Menu,
  Radio,
  Share2,
  ShieldCheck,
  Sparkles,
  Table2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { DynamicTournamentSummary } from '../types/tournament.ts';
import { toBn } from '../utils/bracket.ts';
import { getMatchElapsedClock } from '../utils/dynamicBracket.ts';
import { getStoredUserToken } from './UserPortal.tsx';

export default function LandingPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const [tournaments, setTournaments] = useState<DynamicTournamentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [listFilter, setListFilter] = useState<'all' | 'live' | 'knockout' | 'group_knockout'>('all');
  const isLoggedIn = Boolean(getStoredUserToken());

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch('/api/tournaments', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : { tournaments: [] }))
        .then((data: { tournaments?: DynamicTournamentSummary[] }) => {
          if (active) setTournaments(data.tournaments ?? []);
        })
        .catch(() => {
          if (active) setTournaments([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    load();
    const poll = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') load();
    }, 5000);
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      active = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, []);

  return (
    <div className="min-h-screen flex flex-col pb-16 sm:pb-0">
      {/* Sticky Navbar */}
      <header className="sticky top-0 z-40 w-full bg-[#060a1a]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-[1160px] mx-auto px-3 sm:px-6 py-2.5 sm:py-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2 sm:gap-2.5 text-left cursor-pointer min-w-0"
          >
            <img
              src="/logo.png"
              alt="KhelaLive"
              className="h-8 sm:h-10 w-auto object-contain rounded-lg shrink-0"
            />
            <div className="min-w-0">
              <div className="font-bangla-display text-base sm:text-xl font-extrabold text-white leading-tight tracking-wide truncate">
                Khela<span className="text-[#a3e635]">Live</span>
              </div>
              <div className="text-[11px] text-[#8d97c4] hidden sm:block">
                নকআউট ব্র্যাকেট ও লাইভ স্কোরবোর্ড
              </div>
            </div>
          </button>

          <div className="hidden sm:flex items-center gap-3 shrink-0">
            <a
              href="#live-tournaments"
              className="hidden md:inline-flex text-xs font-medium text-slate-300 hover:text-white px-2.5 py-1.5"
            >
              টুর্নামেন্টসমূহ
            </a>
            <button
              type="button"
              onClick={() => onNavigate(isLoggedIn ? '/dashboard' : '/login')}
              className="min-h-[38px] px-3.5 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-semibold text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>{isLoggedIn ? 'আমার ড্যাশবোর্ড' : 'লগইন'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="min-h-[38px] px-4 rounded-xl text-xs font-bold bg-[#a3e635] text-slate-950 shadow-lg hover:bg-[#bef264] cursor-pointer"
            >
              টুর্নামেন্ট তৈরি করুন
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="মেনু খুলুন"
            className="sm:hidden min-h-[36px] min-w-[36px] p-2 rounded-xl border border-white/15 bg-white/[0.06] text-white inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Mobile Sidebar Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 sm:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 340, damping: 32 }}
              className="fixed inset-y-0 right-0 w-72 max-w-[82vw] bg-[#0b1128] border-l border-white/15 p-5 flex flex-col justify-between shadow-2xl"
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                  <div className="flex items-center gap-2">
                    <img
                      src="/logo.png"
                      alt="KhelaLive"
                      className="h-8 w-auto object-contain rounded-lg"
                    />
                    <span className="font-bangla-display text-base font-extrabold text-white">
                      KhelaLive
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="বন্ধ করুন"
                    className="p-2 rounded-xl bg-white/[0.06] text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <nav className="flex flex-col gap-2">
                  <a
                    href="#live-tournaments"
                    onClick={() => setMobileMenuOpen(false)}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-medium text-slate-200 flex items-center gap-2.5"
                  >
                    <Radio className="w-4 h-4 text-cyan-300" />
                    চলমান টুর্নামেন্টসমূহ
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate(isLoggedIn ? '/dashboard' : '/login');
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-semibold text-white flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <LogIn className="w-4 h-4 text-[#ffcf4a]" />
                    {isLoggedIn ? 'আমার ড্যাশবোর্ড' : 'অ্যাকাউন্ট লগইন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate('/dashboard');
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-sm font-semibold text-white flex items-center justify-center gap-2 shadow-lg cursor-pointer mt-1"
                  >
                    টুর্নামেন্ট তৈরি করুন
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </nav>
              </div>

              <div className="text-[11px] text-[#8d97c4] border-t border-white/10 pt-3">
                KhelaLive · নকআউট ব্র্যাকেট ও লাইভ স্কোরবোর্ড
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Hero Section */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_20%,#000_55%,transparent_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[680px] h-[340px] rounded-full opacity-35 blur-3xl bg-gradient-to-r from-[#7c5cff] via-[#22d3ee] to-[#ff4fa3]"
        />
        <div className="relative max-w-[1160px] mx-auto px-3 sm:px-6 pt-7 pb-9 sm:pt-20 sm:pb-20 text-center space-y-4 sm:space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/15 text-[11px] sm:text-xs font-semibold text-[#ffcf4a] shadow-sm">
            <Sparkles className="w-3.5 h-3.5" />
            ডায়নামিক নকআউট ও গ্রুপ পয়েন্ট টেবিল প্ল্যাটফর্ম
          </div>

          <h1 className="font-bangla-display text-2xl sm:text-5xl lg:text-6xl font-extrabold text-white leading-[1.22] max-w-4xl mx-auto text-balance">
            নিজের ফুটবল টুর্নামেন্ট তৈরি করুন,{' '}
            <span className="bg-gradient-to-r from-[#22d3ee] via-[#ffcf4a] to-[#ff4fa3] bg-clip-text text-transparent">
              লাইভ স্কোর ও ব্র্যাকেট
            </span>{' '}
            শেয়ার করুন মুহূর্তেই
          </h1>

          <p className="text-xs sm:text-base text-slate-300/90 max-w-2xl mx-auto leading-relaxed">
            নকআউট অথবা গ্রুপ + পয়েন্ট টেবিল মোড বেছে নিন, দলের খেলোয়াড় ও সূচি সাজান, আর একটি পাবলিক লিংকের মাধ্যমে সব দর্শককে লাইভ গোল, সাউন্ড ও চ্যাম্পিয়ন পপ-আপসহ খেলা দেখান।
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 sm:gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="w-full sm:w-auto min-h-[46px] sm:min-h-[48px] px-6 py-3 rounded-full text-sm font-bold bg-[#a3e635] text-slate-950 shadow-[0_12px_36px_rgba(163,230,53,0.3)] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[#bef264] active:scale-[0.98] transition-transform"
            >
              {isLoggedIn ? 'ড্যাশবোর্ডে যান' : 'ফ্রি শুরু করুন'}
              <ArrowRight className="w-4 h-4" />
            </button>
            <a
              href="#live-tournaments"
              className="w-full sm:w-auto min-h-[46px] sm:min-h-[48px] px-6 py-3 rounded-2xl text-sm font-semibold border border-white/15 bg-white/[0.06] text-white hover:bg-white/10 inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Radio className="w-4 h-4 text-emerald-400" />
              চলমান টুর্নামেন্ট দেখুন
            </a>
          </div>

          {/* Live Platform Stats Strip */}
          <div className="pt-4 flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 text-xs">
            <div className="px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-white/10 text-slate-200">
              মোট টুর্নামেন্ট: <b className="text-[#ffcf4a] tabular-nums">{toBn(tournaments.length)}</b>
            </div>
            <div className="px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-white/10 text-slate-200">
              চলমান লাইভ ম্যাচ:{' '}
              <b className="text-emerald-300 tabular-nums">
                {toBn(tournaments.reduce((sum, t) => sum + (t.liveMatches?.length ?? 0), 0))}
              </b>
            </div>
            <div className="px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-white/10 text-slate-200">
              মোড: <b className="text-cyan-300">নকআউট ও গ্রুপ + পয়েন্ট টেবিল</b>
            </div>
          </div>
        </div>
      </section>

      {/* Two Supported Tournament Modes */}
      <section className="max-w-[1160px] w-full mx-auto px-3 sm:px-6 pb-8 sm:pb-10">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-3xl border border-cyan-400/25 bg-gradient-to-br from-cyan-500/12 via-[#0e142d]/90 to-[#0b1024]/95 p-5 sm:p-6 space-y-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_16px_40px_rgba(0,0,0,0.35)] hover:border-cyan-400/50 transition-all">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-xs font-bold text-cyan-200">
              <Trophy className="w-3.5 h-3.5" />
              মোড ১ · সরাসরি নকআউট
            </div>
            <h3 className="font-bangla-display text-lg sm:text-xl font-bold text-white">
              সিমেট্রিক নকআউট ব্র্যাকেট (৪, ৮, ১৬, ৩২ দল)
            </h3>
            <p className="text-xs sm:text-sm text-[#8d97c4] leading-relaxed">
              দুই দিক থেকে আসা সিমেট্রিক ফ্লো-চার্ট ও কার্ড ভিউ, অটোমেটিক টাইমার (১ম/২য় অর্ধ, এক্সট্রা টাইম ও পেনাল্টি শুটআউট) এবং ফাইনালিস্টদের জন্য গ্র্যান্ড চ্যাম্পিয়ন পপ-আপ।
            </p>
          </div>

          <div className="rounded-3xl border border-amber-400/25 bg-gradient-to-br from-amber-500/12 via-[#0e142d]/90 to-[#0b1024]/95 p-5 sm:p-6 space-y-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_16px_40px_rgba(0,0,0,0.35)] hover:border-amber-400/50 transition-all">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-xs font-bold text-[#ffcf4a]">
              <Table2 className="w-3.5 h-3.5" />
              মোড ২ · গ্রুপ + নকআউট
            </div>
            <h3 className="font-bangla-display text-lg sm:text-xl font-bold text-white">
              লাইভ পয়েন্ট টেবিল + নকআউট প্রগ্রেশন
            </h3>
            <p className="text-xs sm:text-sm text-[#8d97c4] leading-relaxed">
              ২, ৪ বা ৮ গ্রুপে যেকোনো দল বণ্টন, ড্র সাপোর্টসহ রাউন্ড-রবিন ম্যাচ, রিয়েল-টাইম পয়েন্ট টেবিল (Pts, GD, GF) এবং গ্রুপ শেষে সেরা ২-এর ঘাত দল নিয়ে নকআউট পর্ব।
            </p>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section className="max-w-[1160px] w-full mx-auto px-3 sm:px-6 pb-10 sm:pb-14">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: Radio,
              color: 'text-emerald-300',
              bg: 'bg-emerald-500/15 border-emerald-400/25',
              title: 'লাইভ পপ-আপ, কনফেটি ও সাউন্ড',
              desc: 'গোল হলে বড় GOAL! এবং ম্যাচ জিতলে WINNER! / CHAMPION! পপ-আপ, কনফেটি ও মিউট-যোগ্য সাউন্ড ইফেক্ট।',
            },
            {
              icon: Users,
              color: 'text-cyan-300',
              bg: 'bg-cyan-500/15 border-cyan-400/25',
              title: 'লাইনআপ ও ফুটবল পিচ ভিউ',
              desc: 'প্রতি দলে ২০ জন খেলোয়াড় (GK, DEF, MID, ATT), শুরুর একাদশ, সাবস্টিটিউশন, কার্ড ও খেলার মিনিট হিসাব।',
            },
            {
              icon: Award,
              color: 'text-[#ffcf4a]',
              bg: 'bg-amber-500/15 border-amber-400/25',
              title: 'অ্যাসিস্ট, MOTM ও প্লেয়ার প্রোফাইল',
              desc: 'গোলের অ্যাসিস্ট, ম্যাচের ম্যান অব দ্য ম্যাচ (⭐ MOTM) এবং যেকোনো খেলোয়াড়ে ক্লিক করে পুরো টুর্নামেন্টের ইতিহাস।',
            },
            {
              icon: Calendar,
              color: 'text-violet-300',
              bg: 'bg-violet-500/15 border-violet-400/25',
              title: 'ম্যাচ টাইমার, ET ও পেনাল্টি',
              desc: 'হাফটাইম, ইনজুরি সময় (+১/+২), এক্সট্রা টাইম ও পেনাল্টি শুটআউট — সবই অর্গানাইজারের পূর্ণ নিয়ন্ত্রণে।',
            },
            {
              icon: ShieldCheck,
              color: 'text-sky-300',
              bg: 'bg-sky-500/15 border-sky-400/25',
              title: 'Google লগইন ও কো-অর্গানাইজার',
              desc: 'Google সাইন-ইন, প্রোফাইল ড্যাশবোর্ড এবং ইমেইলের মাধ্যমে একাধিক কো-অর্গানাইজার / মডারেটর যোগ করার সুবিধা।',
            },
            {
              icon: Share2,
              color: 'text-pink-300',
              bg: 'bg-pink-500/15 border-pink-400/25',
              title: 'কাস্টম মিডিয়া ও ১-ক্লিক লিংক',
              desc: 'দলের লোগো, টুর্নামেন্ট ব্যানার, ট্রফির ছবি আপলোড এবং লগইন ছাড়াই যেকোনো ডিভাইসে পাবলিক লাইভ লিংক।',
            },
          ].map((feat) => (
            <div
              key={feat.title}
              className="rounded-2xl border border-white/12 bg-gradient-to-b from-[#111938]/85 to-[#0b1024]/90 hover:border-cyan-400/35 hover:-translate-y-0.5 transition-all p-5 space-y-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_30px_rgba(0,0,0,0.3)]"
            >
              <div className={`w-10 h-10 rounded-xl border grid place-items-center ${feat.bg}`}>
                <feat.icon className={`w-5 h-5 ${feat.color}`} />
              </div>
              <h3 className="font-bangla-display text-base font-bold text-white">{feat.title}</h3>
              <p className="text-xs sm:text-sm text-[#8d97c4] leading-relaxed">{feat.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Published Tournaments List */}
      <section
        id="live-tournaments"
        className="max-w-[1160px] w-full mx-auto px-3 sm:px-6 pb-16 space-y-5 flex-1"
      >
        {/* Featured Stadium Spotlight Card */}
        {tournaments.length > 0 && (() => {
          const featured =
            tournaments.find((t) => (t.liveMatches?.length ?? 0) > 0) ?? tournaments[0];
          const hasLive = (featured.liveMatches?.length ?? 0) > 0;
          return (
            <div
              onClick={() => onNavigate(`/t/${featured.slug}`)}
              className="relative overflow-hidden rounded-3xl border border-[#a3e635]/30 bg-gradient-to-br from-[#0e2618] via-[#0c1622] to-[#080d18] p-5 sm:p-6 shadow-2xl cursor-pointer active:scale-[0.99] transition-transform"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-10 -bottom-10 w-44 h-44 rounded-full bg-[#a3e635]/15 blur-2xl"
              />
              <div className="relative z-10 space-y-3">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#a3e635] text-slate-950 text-[11px] font-extrabold uppercase tracking-wide">
                  <span
                    className={`w-2 h-2 rounded-full bg-slate-950 ${
                      hasLive ? 'animate-pulse' : ''
                    }`}
                  />
                  {hasLive ? 'LIVE NOW' : 'চলমান আসর'}
                </div>
                <h2 className="font-bangla-display text-xl sm:text-3xl font-extrabold text-white leading-snug">
                  {featured.title}
                </h2>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#a3e635]" />
                    {featured.venue}
                  </span>
                  <span>·</span>
                  <span>{toBn(featured.teamCount)} দল</span>
                </div>
                <div className="pt-1">
                  <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#a3e635] text-slate-950 text-xs font-extrabold shadow-md">
                    টুর্নামেন্ট দেখুন
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              ['all', 'সব'],
              ['live', 'লাইভ'],
              ['knockout', 'নকআউট'],
              ['group_knockout', 'গ্রুপ + নকআউট'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setListFilter(key)}
              className={`shrink-0 min-h-[34px] px-4 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                listFilter === key
                  ? 'bg-[#a3e635] text-slate-950 border-[#a3e635]'
                  : 'bg-[#0e1525] text-slate-300 border-white/12 hover:border-white/25'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-bangla-display text-lg sm:text-2xl font-bold text-white">
              প্রকাশিত টুর্নামেন্টসমূহ
            </h2>
            <p className="text-xs sm:text-sm text-[#8d97c4]">
              যেকোনো টুর্নামেন্টে ক্লিক করে লাইভ স্কোর ও ব্র্যাকেট দেখুন।
            </p>
          </div>
        </div>

        {(() => {
          const liveItems = tournaments.flatMap((t) =>
            (t.liveMatches ?? []).map((m) => ({ tournament: t, match: m }))
          );
          if (liveItems.length === 0) return null;
          return (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                এখনই লাইভ চলছে ({toBn(liveItems.length)})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {liveItems.map(({ tournament, match }) => {
                  const clock = getMatchElapsedClock(
                    {
                      sa: match.scoreA,
                      sb: match.scoreB,
                      done: false,
                      w: null,
                      startedAt: match.startedAt,
                      paused: match.paused,
                      elapsedSeconds: match.elapsedSeconds,
                    },
                    nowMs,
                    match.halfMinutes ?? 45
                  );
                  return (
                    <div
                      key={`${tournament.id}-${match.matchNo}`}
                      onClick={() => onNavigate(`/t/${tournament.slug}`)}
                      className="rounded-2xl border border-emerald-400/35 bg-gradient-to-br from-emerald-500/10 to-[#0e142d]/95 p-4 space-y-2.5 cursor-pointer hover:border-emerald-300/60 transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#8d97c4] truncate">{tournament.title}</span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold tabular-nums shrink-0">
                          {match.paused ? `⏸ ${clock}` : clock || 'লাইভ'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-sm font-bold text-white">
                        <span className="flex-1 truncate">{match.teamAName}</span>
                        <span className="px-3 py-1 rounded-xl bg-[#060a1a] border border-white/15 text-[#ffcf4a] tabular-nums shrink-0">
                          {toBn(match.scoreA)} - {toBn(match.scoreB)}
                        </span>
                        <span className="flex-1 text-right truncate">{match.teamBName}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {loading ? (
          <div className="py-10 text-center text-sm text-[#8d97c4]">টুর্নামেন্ট লোড হচ্ছে...</div>
        ) : tournaments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.03] p-10 text-center space-y-3">
            <Users className="w-8 h-8 text-[#8d97c4] mx-auto" />
            <div className="text-sm text-slate-200">
              এখনো কোনো ইউজার টুর্নামেন্ট তৈরি করেনি। প্রথম টুর্নামেন্ট আপনিই তৈরি করুন!
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="min-h-[40px] px-5 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 cursor-pointer"
            >
              টুর্নামেন্ট তৈরি করুন
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {tournaments
              .filter((t) => {
                if (listFilter === 'live') return (t.liveMatches?.length ?? 0) > 0;
                if (listFilter === 'knockout') return (t.format ?? 'knockout') === 'knockout';
                if (listFilter === 'group_knockout') return t.format === 'group_knockout';
                return true;
              })
              .map((t) => (
              <div
                key={t.id}
                className="rounded-2xl border border-white/12 bg-gradient-to-b from-[#111938]/90 to-[#0b1024]/95 p-5 flex flex-col justify-between gap-4 hover:border-cyan-400/45 hover:-translate-y-0.5 transition-all shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_30px_rgba(0,0,0,0.35)]"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-[11px] font-semibold text-[#ffcf4a]">
                        {toBn(t.teamCount)} দল
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-[10px] font-semibold text-cyan-200">
                        {t.format === 'group_knockout' ? 'গ্রুপ + নকআউট' : 'নকআউট'}
                      </span>
                    </div>
                    {(t.liveMatches?.length ?? 0) > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        লাইভ ({toBn(t.liveMatches!.length)})
                      </span>
                    ) : (
                      <span className="text-[#8d97c4] truncate max-w-[140px]">
                        আয়োজক: {t.ownerName}
                      </span>
                    )}
                  </div>
                  <h3 className="font-bangla-display text-lg font-bold text-white leading-snug">
                    {t.title}
                  </h3>
                  <p className="text-xs text-[#8d97c4] line-clamp-2">{t.venue}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(`/t/${t.slug}`)}
                  className="w-full min-h-[40px] px-4 rounded-xl text-xs font-semibold bg-white/[0.07] hover:bg-cyan-400 hover:text-slate-950 text-white border border-white/12 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  লাইভ ব্র্যাকেট দেখুন
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#060a1a]/90 backdrop-blur-md">
        <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#8d97c4]">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="KhelaLive"
              className="h-8 w-auto object-contain rounded-md"
            />
            <span className="font-bangla-display text-base font-extrabold text-white">
              KhelaLive
            </span>
          </div>
          <div>© ২০২৬ KhelaLive · ডায়নামিক টুর্নামেন্ট ও লাইভ স্কোর প্ল্যাটফর্ম</div>
        </div>
      </footer>

      {/* Mobile App Bottom Navigation Bar */}
      <nav
        aria-label="মোবাইল নেভিগেশন"
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-[#080d22]/95 backdrop-blur-xl border-t border-white/12 pb-[env(safe-area-inset-bottom,0px)]"
      >
        <div className="grid grid-cols-3 h-14">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-[#a3e635] border-t-2 border-[#a3e635] active:scale-95 transition-transform cursor-pointer"
          >
            <Home className="w-4 h-4" />
            হোম
          </button>
          <a
            href="#live-tournaments"
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-300 active:scale-95 transition-transform"
          >
            <Trophy className="w-4 h-4" />
            টুর্নামেন্ট
          </a>
          <button
            type="button"
            onClick={() => onNavigate(isLoggedIn ? '/dashboard' : '/login')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-300 active:scale-95 transition-transform cursor-pointer"
          >
            {isLoggedIn ? (
              <>
                <LayoutDashboard className="w-4 h-4" />
                ড্যাশবোর্ড
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4" />
                লগইন
              </>
            )}
          </button>
        </div>
      </nav>
    </div>
  );
}
