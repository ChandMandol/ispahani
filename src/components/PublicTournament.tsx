import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { MatchRecord, PublicTournamentState, TeamInfo } from '../types/tournament.ts';
import {
  MATCH_DEFS,
  ROUND_META,
  buildScheduleMap,
  getTeamLogoSrc,
  getWinnerIndex,
  getWinnerTeamId,
  isValidScore,
  resolveMatchTeams,
  toBn,
  type RoundKey,
} from '../utils/bracket.ts';

function TeamAvatar({
  team,
  fromMatchNo,
}: {
  team: TeamInfo | null;
  fromMatchNo?: number;
}) {
  if (!team) {
    return <span className="pub-av">?</span>;
  }
  if (team.logo) {
    return (
      <span className="pub-av lg">
        <img
          src={getTeamLogoSrc(team.logo)}
          alt={team.name}
          referrerPolicy="no-referrer"
        />
      </span>
    );
  }
  return (
    <span
      className="pub-av"
      style={{
        background: `linear-gradient(135deg, hsl(${team.hue} 85% 62%), hsl(${team.hue + 40} 80% 42%))`,
      }}
      aria-label={fromMatchNo ? `বিজয়ী ম্যাচ ${toBn(fromMatchNo)}` : team.name}
    >
      {team.short}
    </span>
  );
}

function MatchCard({
  matchNo,
  state,
  scheduleMap,
  variant = 'default',
}: {
  matchNo: number;
  state: PublicTournamentState;
  scheduleMap: Record<number, { dateShort: string; date: string; time: string }>;
  variant?: 'default' | 'semi' | 'final';
}) {
  const [teamAId, teamBId] = resolveMatchTeams(matchNo, state.matches, new Set(), state.matchDefs);
  const teamA = teamAId ? state.teams[teamAId] ?? null : null;
  const teamB = teamBId ? state.teams[teamBId] ?? null : null;
  const rec = state.matches[matchNo];
  const winnerIdx = getWinnerIndex(matchNo, state.matches, state.matchDefs);
  const done = Boolean(rec?.done) && winnerIdx !== null;
  const hasScore = isValidScore(rec?.sa) && isValidScore(rec?.sb);
  const isLive = hasScore && !done;

  const sched = scheduleMap[matchNo];
  const def = (state.matchDefs ?? MATCH_DEFS)[matchNo] ?? MATCH_DEFS[matchNo];
  const fromA = typeof def[0] === 'string' ? undefined : def[0].w;
  const fromB = typeof def[1] === 'string' ? undefined : def[1].w;

  const rowClass = (idx: 0 | 1) => {
    if (done) return winnerIdx === idx ? 'win' : 'lose';
    if (hasScore) return 'live';
    return '';
  };

  const label = matchNo === 49 ? 'ফাইনাল · ম্যাচ ৪৯' : `ম্যাচ ${toBn(matchNo)}`;
  const cardClasses = [
    'pub-m',
    variant === 'semi' ? 'pub-semi' : '',
    variant === 'final' ? 'pub-fin' : '',
    isLive ? 'livec' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const hasPen =
    hasScore &&
    rec!.sa === rec!.sb &&
    isValidScore(rec?.pa) &&
    isValidScore(rec?.pb);
  const penWinnerTeam =
    done && hasPen && winnerIdx !== null ? (winnerIdx === 0 ? teamA : teamB) : null;

  return (
    <div className={cardClasses}>
      <div className="pub-meta">
        {sched ? (
          <>
            <b>{sched.dateShort}</b>, {sched.time}
          </>
        ) : done ? (
          'ম্যাচ সম্পন্ন'
        ) : (
          'সময় শীঘ্রই জানানো হবে'
        )}
      </div>

      <div className={`pub-t ${teamA ? rowClass(0) : 'w'}`}>
        <TeamAvatar team={teamA} fromMatchNo={fromA} />
        <span className="nm">
          {teamA ? teamA.name : `বিজয়ী, ম্যাচ ${toBn(fromA ?? '')}`}
        </span>
        {teamA && isValidScore(rec?.sa) && (
          <span className="pub-sc">
            {toBn(rec.sa)}
            {hasPen ? `(${toBn(rec!.pa!)})` : ''}
          </span>
        )}
      </div>

      <div className="pub-num">
        <span>{label}</span>
        {done && <span className="fn">✓ শেষ</span>}
        {!done && hasScore && (
          <span className="lv">
            <i className="pub-dot" />
            লাইভ
          </span>
        )}
      </div>

      <div className={`pub-t ${teamB ? rowClass(1) : 'w'}`}>
        <TeamAvatar team={teamB} fromMatchNo={fromB} />
        <span className="nm">
          {teamB ? teamB.name : `বিজয়ী, ম্যাচ ${toBn(fromB ?? '')}`}
        </span>
        {teamB && isValidScore(rec?.sb) && (
          <span className="pub-sc">
            {toBn(rec.sb)}
            {hasPen ? `(${toBn(rec!.pb!)})` : ''}
          </span>
        )}
      </div>

      {penWinnerTeam && (
        <div className="text-[11px] font-semibold text-[#ffcf4a] text-center pt-1 px-1.5 truncate">
          পেনাল্টি: {penWinnerTeam.name} জয়ী
        </div>
      )}
    </div>
  );
}

function TrophySvg({
  trophyId,
  compact = false,
}: {
  trophyId?: string | null;
  compact?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [trophyId]);

  if (trophyId && !imgFailed) {
    return (
      <div className="pub-cupwrap" style={compact ? { marginBottom: 4 } : undefined}>
        <img
          src={getTeamLogoSrc(trophyId)}
          alt="চ্যাম্পিয়নশিপ ট্রফি"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="pub-cup object-contain drop-shadow-[0_12px_28px_rgba(255,207,74,0.35)]"
          style={compact ? { width: 96, height: 118, margin: '0 auto' } : undefined}
        />
      </div>
    );
  }

  return (
    <div className="pub-cupwrap" style={compact ? { marginBottom: 4 } : undefined}>
      <svg
        className="pub-cup"
        style={compact ? { width: 88, height: 110, margin: '0 auto' } : undefined}
        viewBox="0 0 120 150"
        aria-label="ট্রফি"
      >
        <defs>
          <linearGradient id="cupGold" x1="0" x2="1">
            <stop offset="0" stopColor="#c8921c" />
            <stop offset=".5" stopColor="#fff0a8" />
            <stop offset="1" stopColor="#c8921c" />
          </linearGradient>
        </defs>
        <path
          d="M30 14h60v34c0 24-14 40-30 40S30 72 30 48z"
          fill="url(#cupGold)"
        />
        <path
          d="M30 22H12c0 22 8 34 22 38M90 22h18c0 22-8 34-22 38"
          fill="none"
          stroke="url(#cupGold)"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <rect x="54" y="86" width="12" height="28" fill="url(#cupGold)" />
        <path d="M34 114h52l6 22H28z" fill="url(#cupGold)" />
        <rect x="24" y="134" width="72" height="10" rx="3" fill="#9a6f12" />
      </svg>
    </div>
  );
}

interface MatchCelebrationEvent {
  id: number;
  kind: 'goal' | 'win';
  matchNo: number;
  team: TeamInfo;
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  penA?: number | null;
  penB?: number | null;
}

const MOBILE_ROUNDS: { key: RoundKey; label: string; matches: number[] }[] = [
  { key: 'group', label: 'গ্রুপ স্টেজ', matches: [39, 40, 41, 42] },
  { key: 'quarter', label: 'কোয়ার্টার', matches: [43, 44, 45, 46] },
  { key: 'semi', label: 'সেমিফাইনাল', matches: [47, 48] },
  { key: 'final', label: 'ফাইনাল', matches: [49] },
];

export default function PublicTournament({
  initialState,
  onNavigate,
}: {
  initialState: PublicTournamentState | null;
  onNavigate?: (to: string) => void;
}) {
  const [state, setState] = useState<PublicTournamentState | null>(initialState);
  const [mobileRound, setMobileRound] = useState<RoundKey>('group');
  const [mobileFullView, setMobileFullView] = useState(true);
  const [bannerLoadFailed, setBannerLoadFailed] = useState(false);
  const [liveUsers, setLiveUsers] = useState<number>(1);
  const [celebration, setCelebration] = useState<MatchCelebrationEvent | null>(null);
  const prevMatchesRef = useRef<Record<number, MatchRecord> | null>(null);
  const lastUpdatedAtRef = useRef<string | null>(initialState?.updatedAt ?? null);
  const visitorIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `v-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`
  );
  const bracketWrapRef = useRef<HTMLDivElement>(null);
  const [bracketContainerWidth, setBracketContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1200
  );

  useEffect(() => {
    const updateWidth = () => {
      const el = bracketWrapRef.current;
      if (el && el.clientWidth > 0) {
        setBracketContainerWidth(el.clientWidth);
      } else {
        setBracketContainerWidth(window.innerWidth);
      }
    };
    updateWidth();
    const ro =
      typeof ResizeObserver !== 'undefined' && bracketWrapRef.current
        ? new ResizeObserver(updateWidth)
        : null;
    if (ro && bracketWrapRef.current) {
      ro.observe(bracketWrapRef.current);
    }
    window.addEventListener('resize', updateWidth);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, [state, mobileFullView]);

  useEffect(() => {
    let active = true;

    const applyState = (next: PublicTournamentState | null) => {
      if (!active || !next) return;
      if (lastUpdatedAtRef.current && next.updatedAt === lastUpdatedAtRef.current) {
        return;
      }
      lastUpdatedAtRef.current = next.updatedAt;
      setState(next);
    };

    const fetchLatest = async () => {
      try {
        const res = await fetch('/api/tournament', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as PublicTournamentState | null;
        applyState(data);
      } catch {
        // SSE or next poll will sync when available
      }
    };

    void fetchLatest();

    const es = new EventSource('/api/events');
    es.addEventListener('tournament', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as PublicTournamentState;
        applyState(parsed);
      } catch {
        // ignore malformed frame
      }
    });

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void fetchLatest();
      }
    }, 2000);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchLatest();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisible);
      es.close();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const visitorId = visitorIdRef.current;

    const pingPresence = async () => {
      try {
        const res = await fetch('/api/presence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: visitorId }),
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { count?: unknown };
        if (active && typeof data?.count === 'number' && data.count >= 1) {
          setLiveUsers(data.count);
        }
      } catch {
        // retry on next 1-second tick
      }
    };

    const sendLeaveBeacon = () => {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          navigator.sendBeacon(
            '/api/presence/leave',
            new Blob([JSON.stringify({ id: visitorId })], { type: 'application/json' })
          );
        }
      } catch {
        // ignore
      }
    };

    void pingPresence();
    const timer = window.setInterval(pingPresence, 1000);
    window.addEventListener('pagehide', sendLeaveBeacon);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('pagehide', sendLeaveBeacon);
      sendLeaveBeacon();
    };
  }, []);

  const scheduleMap = useMemo(
    () => (state ? buildScheduleMap(state.schedule) : {}),
    [state]
  );

  const bannerSrc = state?.bannerId
    ? getTeamLogoSrc(state.bannerId)
    : '/assets/aistudio/1794202427_cb821813.png';

  useEffect(() => {
    setBannerLoadFailed(false);
  }, [bannerSrc]);

  useEffect(() => {
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!iconLink) return;
    if (state?.logoId) {
      iconLink.removeAttribute('type');
      iconLink.href = getTeamLogoSrc(state.logoId);
    } else {
      iconLink.type = 'image/svg+xml';
      iconLink.href = '/assets/aistudio/1794202427_cb821813.png';
    }
  }, [state?.logoId]);

  useEffect(() => {
    if (!state) return;
    if (prevMatchesRef.current === null) {
      prevMatchesRef.current = state.matches;
      return;
    }
    const prevMatches = prevMatchesRef.current;
    let detected: MatchCelebrationEvent | null = null;

    // 1. Check if any match just finished with a winner
    for (const key of Object.keys(state.matches)) {
      const matchNo = Number(key);
      const curr = state.matches[matchNo];
      if (!curr?.done || !isValidScore(curr.sa) || !isValidScore(curr.sb)) continue;

      const prev = prevMatches[matchNo];
      const wasDone =
        Boolean(prev?.done) && getWinnerIndex(matchNo, prevMatches, state.matchDefs) !== null;
      const winnerIdx = getWinnerIndex(matchNo, state.matches, state.matchDefs);

      if (!wasDone && winnerIdx !== null) {
        const [teamAId, teamBId] = resolveMatchTeams(
          matchNo,
          state.matches,
          new Set(),
          state.matchDefs
        );
        const teamA = teamAId ? state.teams[teamAId] ?? null : null;
        const teamB = teamBId ? state.teams[teamBId] ?? null : null;
        const winnerTeam = winnerIdx === 0 ? teamA : teamB;
        if (winnerTeam) {
          detected = {
            id: Date.now(),
            kind: 'win',
            matchNo,
            team: winnerTeam,
            teamAName: teamA?.name ?? 'দল ১',
            teamBName: teamB?.name ?? 'দল ২',
            scoreA: curr.sa,
            scoreB: curr.sb,
            penA: isValidScore(curr.pa) ? curr.pa : null,
            penB: isValidScore(curr.pb) ? curr.pb : null,
          };
          break;
        }
      }
    }

    // 2. Otherwise check if any team scored a goal
    if (!detected) {
      for (const key of Object.keys(state.matches)) {
        const matchNo = Number(key);
        const curr = state.matches[matchNo];
        if (!curr || !isValidScore(curr.sa) || !isValidScore(curr.sb)) continue;

        const prev = prevMatches[matchNo];
        const prevSa = isValidScore(prev?.sa) ? prev.sa : 0;
        const prevSb = isValidScore(prev?.sb) ? prev.sb : 0;
        const diffA = curr.sa - prevSa;
        const diffB = curr.sb - prevSb;

        if (diffA > 0 || diffB > 0) {
          const [teamAId, teamBId] = resolveMatchTeams(
            matchNo,
            state.matches,
            new Set(),
            state.matchDefs
          );
          const teamA = teamAId ? state.teams[teamAId] ?? null : null;
          const teamB = teamBId ? state.teams[teamBId] ?? null : null;
          const scorerSide: 0 | 1 = diffA >= diffB && diffA > 0 ? 0 : 1;
          const scoringTeam = scorerSide === 0 ? teamA : teamB;
          if (scoringTeam) {
            detected = {
              id: Date.now(),
              kind: 'goal',
              matchNo,
              team: scoringTeam,
              teamAName: teamA?.name ?? 'দল ১',
              teamBName: teamB?.name ?? 'দল ২',
              scoreA: curr.sa,
              scoreB: curr.sb,
            };
            break;
          }
        }
      }
    }

    prevMatchesRef.current = state.matches;
    if (detected) {
      setCelebration(detected);
    }
  }, [state]);

  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(() => {
      setCelebration(null);
    }, 4500);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCelebration(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [celebration]);

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 text-center">
        <div className="space-y-3">
          <div className="w-10 h-10 rounded-full border-2 border-cyan-400/40 border-t-cyan-300 animate-spin mx-auto" />
          <p className="text-sm text-[#8d97c4]">টুর্নামেন্টের তথ্য লোড হচ্ছে…</p>
        </div>
      </div>
    );
  }

  const championId = getWinnerTeamId(49, state.matches, state.matchDefs);
  const championTeam = championId ? state.teams[championId] ?? null : null;

  const activeMobileGroup =
    MOBILE_ROUNDS.find((r) => r.key === mobileRound) ?? MOBILE_ROUNDS[0];

  return (
    <div className="min-h-screen">
      {/* Formal Sticky Navbar */}
      <header className="sticky top-0 z-40 w-full bg-[#060a1a]/88 backdrop-blur-md border-b border-white/10">
        <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="h-9 sm:h-11 px-2 py-1 rounded-lg bg-white border border-white/20 shadow-sm shrink-0 flex items-center justify-center">
              <img
                src={
                  state.logoId
                    ? getTeamLogoSrc(state.logoId)
                    : '/assets/aistudio/1794202427_cb821813.png'
                }
                alt={`${state.settings.titleLine1} ${state.settings.titleLine2}`}
                className="h-full w-auto object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <span className="font-bangla-display text-sm sm:text-base font-bold text-white tracking-wide truncate">
              {state.settings.titleLine1} {state.settings.titleLine2}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 whitespace-nowrap shrink-0">
            <span
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-emerald-300 tabular-nums"
              title="এই মুহূর্তে সাইটে সক্রিয় দর্শক"
            >
              <span
                className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">লাইভ দর্শক:</span>
              <span>{toBn(liveUsers)} জন</span>
            </span>
            <span aria-hidden="true" className="text-white/25 hidden sm:inline">
              ·
            </span>
            <span className="hidden sm:inline text-xs sm:text-sm text-slate-300/85">
              চতুর্থ আসর · ২০২৬
            </span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/dashboard')}
                className="min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white hover:opacity-95 transition-opacity cursor-pointer"
              >
                টুর্নামেন্ট তৈরি / লগইন
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Unified Formal Hero Showcase */}
      <section
        className="max-w-[1160px] mx-auto px-4 sm:px-6 pt-5 sm:pt-6"
        aria-label="টুর্নামেন্ট শিরোনাম ও সংক্ষিপ্ত চিত্র"
      >
        {state.bannerId ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-xs sm:text-sm font-medium text-[#ffcf4a]">
                {state.settings.subtitle}
              </div>
              <h1 className="font-bangla-display text-2xl sm:text-3xl lg:text-4xl font-extrabold text-white leading-tight text-balance">
                {state.settings.titleLine1} {state.settings.titleLine2}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300">
                ভেন্যু: {state.settings.venue}
              </p>
            </div>

            <div className="relative aspect-[16/9] sm:aspect-[8/3] rounded-2xl overflow-hidden border border-white/12 bg-[#0b122c] shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
              {!bannerLoadFailed ? (
                <img
                  key={bannerSrc}
                  src={bannerSrc}
                  alt={`${state.settings.titleLine1} ${state.settings.titleLine2}`}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerLoadFailed(true)}
                />
              ) : (
                <div
                  className="w-full h-full"
                  style={{
                    background:
                      'radial-gradient(circle at 20% 25%, rgba(124,92,255,0.45), transparent 55%), linear-gradient(135deg, #0b122c 0%, #060a1a 100%)',
                  }}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="relative w-full aspect-[8/3] rounded-2xl overflow-hidden border border-white/15 bg-white shadow-[0_24px_60px_rgba(0,0,0,0.45)] flex items-center justify-center p-2.5 sm:p-5 lg:p-7">
              {!bannerLoadFailed ? (
                <img
                  key={bannerSrc}
                  src={bannerSrc}
                  width={1600}
                  height={600}
                  alt={`${state.settings.titleLine1} ${state.settings.titleLine2}`}
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerLoadFailed(true)}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-center bg-[#0b122c] rounded-xl p-4">
                  <h1 className="font-bangla-display text-xl sm:text-3xl font-extrabold text-white">
                    {state.settings.titleLine1} {state.settings.titleLine2}
                  </h1>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 px-1 text-xs sm:text-sm">
              <div className="font-medium text-[#ffcf4a]">
                {state.settings.subtitle}
              </div>
              <div className="text-slate-300/90">
                চূড়ান্ত পর্ব: ঢাকা ({state.settings.venue}) · জাতীয় স্টেডিয়াম, ঢাকা
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Mobile Champion Banner (if crowned) */}
      {championTeam && (
        <div className="lg:hidden max-w-md mx-auto px-4 mt-5">
          <div className="pub-champ shadow-lg">
            🏆 চ্যাম্পিয়ন: {championTeam.name}
          </div>
        </div>
      )}

      {/* Mobile View Mode Bar (< 1024px) */}
      <div className="lg:hidden max-w-2xl mx-auto px-3 sm:px-4 mt-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-xs text-[#8d97c4]">
            {mobileFullView ? 'সম্পূর্ণ নকআউট ব্র্যাকেট' : 'রাউন্ড বেছে ম্যাচ দেখুন'}
          </span>
          <button
            type="button"
            onClick={() => setMobileFullView((v) => !v)}
            className="min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-semibold border border-white/15 bg-white/[0.06] text-[#f3f5ff] hover:border-white/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {mobileFullView ? 'রাউন্ড অনুযায়ী দেখুন' : 'সম্পূর্ণ ব্র্যাকেট দেখুন'}
          </button>
        </div>

        {!mobileFullView && (
          <div>
            <div
              role="tablist"
              aria-label="টুর্নামেন্ট রাউন্ড"
              className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-white/[0.05] border border-white/10"
            >
              {MOBILE_ROUNDS.map((round) => {
                const active = round.key === mobileRound;
                return (
                  <button
                    key={round.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMobileRound(round.key)}
                    className={`min-h-[44px] px-1.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white shadow-md'
                        : 'text-[#8d97c4] hover:text-white'
                    }`}
                  >
                    {round.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 space-y-3.5">
              {mobileRound === 'final' && (
                <div className="flex flex-col items-center pt-1 pb-2">
                  <TrophySvg trophyId={state.trophyId} compact />
                </div>
              )}
              {activeMobileGroup.matches.map((matchNo) => {
                const meta = ROUND_META[matchNo];
                const variant =
                  meta.key === 'final'
                    ? 'final'
                    : meta.key === 'semi'
                      ? 'semi'
                      : 'default';
                return (
                  <MatchCard
                    key={matchNo}
                    matchNo={matchNo}
                    state={state}
                    scheduleMap={scheduleMap}
                    variant={variant}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Classic 7-Column Symmetrical Bracket (scales cleanly on mobile <768px, auto-fits 768px+) */}
      <div
        ref={bracketWrapRef}
        className={mobileFullView ? 'block w-full overflow-hidden px-2 md:px-0' : 'hidden lg:block'}
      >
        {(() => {
          const isScaledMobile =
            mobileFullView && bracketContainerWidth > 0 && bracketContainerWidth < 768;
          const mobileScale = isScaledMobile
            ? Math.min(1, Math.max(0.25, (bracketContainerWidth - 16) / 1060))
            : 1;
          return (
            <div
              className={isScaledMobile ? 'pub-bracket-scaled relative mx-auto' : undefined}
              style={
                isScaledMobile
                  ? {
                      width: Math.floor(1060 * mobileScale),
                      height: Math.ceil(636 * mobileScale),
                    }
                  : undefined
              }
            >
              <div
                style={
                  isScaledMobile
                    ? {
                        width: 1060,
                        transform: `scale(${mobileScale})`,
                        transformOrigin: 'top left',
                      }
                    : undefined
                }
              >
        <div className="pub-scroll">
          <div className="pub-bracket">
            {/* Left Group Stage */}
            <div className="pub-col">
              <div className="pub-rl">
                <b>গ্রুপ স্টেজ</b>
              </div>
              <MatchCard matchNo={41} state={state} scheduleMap={scheduleMap} />
              <MatchCard matchNo={40} state={state} scheduleMap={scheduleMap} />
            </div>

            <div className="pub-gap">
              <i className="h" style={{ top: '25%' }} />
              <i className="h" style={{ top: '75%' }} />
            </div>

            {/* Left Quarter Finals */}
            <div className="pub-col">
              <div className="pub-rl">
                <b>কোয়ার্টার ফাইনাল</b>
              </div>
              <MatchCard matchNo={44} state={state} scheduleMap={scheduleMap} />
              <MatchCard matchNo={45} state={state} scheduleMap={scheduleMap} />
            </div>

            <div className="pub-gap">
              <i
                className="el"
                style={{
                  top: '25%',
                  height: '25%',
                  left: 0,
                  width: '50%',
                  borderWidth: '2px 2px 0 0',
                  borderRadius: '0 14px 0 0',
                }}
              />
              <i
                className="el"
                style={{
                  top: '50%',
                  height: '25%',
                  left: 0,
                  width: '50%',
                  borderWidth: '0 2px 2px 0',
                  borderRadius: '0 0 14px 0',
                }}
              />
              <i className="h" style={{ top: '50%', left: '50%' }} />
            </div>

            {/* Left Semi Final */}
            <div className="pub-col c pub-semi">
              <div className="pub-rl">
                <b>সেমিফাইনাল</b>
              </div>
              <MatchCard
                matchNo={47}
                state={state}
                scheduleMap={scheduleMap}
                variant="semi"
              />
            </div>

            <div className="pub-gap">
              <i className="h hi" style={{ top: '50%' }} />
            </div>

            {/* Final + Trophy */}
            <div className="pub-col c mid">
              <div className="pub-rl">
                <b>ফাইনাল</b>
              </div>
              <TrophySvg trophyId={state.trophyId} />
              {championTeam && (
                <div className="pub-champ">🏆 চ্যাম্পিয়ন: {championTeam.name}</div>
              )}
              <MatchCard
                matchNo={49}
                state={state}
                scheduleMap={scheduleMap}
                variant="final"
              />
            </div>

            <div className="pub-gap">
              <i className="h hi" style={{ top: '50%' }} />
            </div>

            {/* Right Semi Final */}
            <div className="pub-col c pub-semi">
              <div className="pub-rl">
                <b>সেমিফাইনাল</b>
              </div>
              <MatchCard
                matchNo={48}
                state={state}
                scheduleMap={scheduleMap}
                variant="semi"
              />
            </div>

            <div className="pub-gap">
              <i
                className="el"
                style={{
                  top: '25%',
                  height: '25%',
                  right: 0,
                  width: '50%',
                  borderWidth: '2px 0 0 2px',
                  borderRadius: '14px 0 0 0',
                }}
              />
              <i
                className="el"
                style={{
                  top: '50%',
                  height: '25%',
                  right: 0,
                  width: '50%',
                  borderWidth: '0 0 2px 2px',
                  borderRadius: '0 0 0 14px',
                }}
              />
              <i className="h" style={{ top: '50%', left: 0, right: '50%' }} />
            </div>

            {/* Right Quarter Finals */}
            <div className="pub-col">
              <div className="pub-rl">
                <b>কোয়ার্টার ফাইনাল</b>
              </div>
              <MatchCard matchNo={43} state={state} scheduleMap={scheduleMap} />
              <MatchCard matchNo={46} state={state} scheduleMap={scheduleMap} />
            </div>

            <div className="pub-gap">
              <i className="h" style={{ top: '25%' }} />
              <i className="h" style={{ top: '75%' }} />
            </div>

            {/* Right Group Stage */}
            <div className="pub-col">
              <div className="pub-rl">
                <b>গ্রুপ স্টেজ</b>
              </div>
              <MatchCard matchNo={42} state={state} scheduleMap={scheduleMap} />
              <MatchCard matchNo={39} state={state} scheduleMap={scheduleMap} />
            </div>
          </div>
        </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Match Schedule */}
      <section className="pub-schw mt-6 lg:mt-0">
        <h2 className="pub-sch-h">খেলার সূচি</h2>
        <div className="pub-sch">
          {state.schedule.map((day) => (
            <div className="pub-day" key={day.id}>
              <h3>{day.date}</h3>
              <div className="wk">{day.weekday}</div>
              {day.matches.map((slot) => {
                const resolved = resolveMatchTeams(slot.matchNo, state.matches);
                const def = MATCH_DEFS[slot.matchNo];
                const rec = state.matches[slot.matchNo];
                const wi = getWinnerIndex(slot.matchNo, state.matches);
                const hasSc = isValidScore(rec?.sa) && isValidScore(rec?.sb);
                const teamName = (idx: 0 | 1) => {
                  const id = resolved[idx];
                  if (id && state.teams[id]) return state.teams[id].name;
                  const src = def[idx];
                  return typeof src === 'string'
                    ? src
                    : `বিজয়ী, ম্যাচ ${toBn(src.w)}`;
                };
                const hasPen =
                  hasSc &&
                  rec!.sa === rec!.sb &&
                  isValidScore(rec?.pa) &&
                  isValidScore(rec?.pb);
                const scoreText = hasSc
                  ? hasPen
                    ? ` (${toBn(rec.sa!)}(${toBn(rec.pa!)})–${toBn(rec.sb!)}(${toBn(rec.pb!)}))`
                    : ` (${toBn(rec.sa!)}–${toBn(rec.sb!)})`
                  : '';
                const penText =
                  rec?.done && hasPen && wi !== null
                    ? ` · পেনাল্টি: ${teamName(wi)} জয়ী`
                    : '';
                const statusText =
                  rec?.done && wi !== null ? ' ✓ শেষ' : hasSc ? ' ● লাইভ' : '';

                return (
                  <div className="r" key={`${day.id}-${slot.matchNo}`}>
                    <span className="no">ম্যাচ {toBn(slot.matchNo)}</span>
                    <span>
                      {teamName(0)} বনাম {teamName(1)}
                      {scoreText}
                      {penText}
                      {statusText}
                      <small>
                        {slot.time}
                        {slot.stage ? ` · ${slot.stage}` : ''}
                        {' · '}
                        {slot.venue || state.settings.venue}
                      </small>
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      {/* Official Tournament Overview */}
      <section
        className="max-w-[1000px] mx-auto px-4 sm:px-5 pb-8"
        aria-label="টুর্নামেন্ট পরিচিতি"
      >
        <div className="rounded-2xl border border-white/12 bg-white/[0.04] backdrop-blur-md p-5 sm:p-8 shadow-[0_14px_40px_rgba(0,0,0,0.28)] space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <div className="text-xs sm:text-sm font-medium text-[#ffcf4a] mb-1">
                টুর্নামেন্ট পরিচিতি · চতুর্থ আসর
              </div>
              <h2 className="font-bangla-display text-xl sm:text-2xl font-bold text-white leading-snug">
                ইস্পাহানি-প্রথম আলো আন্তবিশ্ববিদ্যালয় ফুটবল টুর্নামেন্ট-২০২৬
              </h2>
            </div>
            <div className="text-xs sm:text-sm text-slate-300/85 shrink-0">
              মোট ৫০টি বিশ্ববিদ্যালয় · ৪টি অঞ্চল · ৮টি গ্রুপ
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-8 text-sm sm:text-[15px] text-slate-200/90 leading-[1.85] text-pretty">
            <p>
              বিশ্ববিদ্যালয়ের শিক্ষার্থীদের নিয়ে চতুর্থবারের মতো আয়োজিত হচ্ছে ‘ইস্পাহানি–প্রথম আলো আন্তবিশ্ববিদ্যালয় ফুটবল টুর্নামেন্ট–২০২৬’। নকআউট পদ্ধতির এবারের টুর্নামেন্টে ঢাকার ৩২টি, চট্টগ্রামের ১০টি এবং রাজশাহী ও খুলনার ৪টি করে মোট ৫০টি বিশ্ববিদ্যালয়ের ফুটবল দল অংশ নিচ্ছে। দেশের চারটি অঞ্চলকে মোট আটটি গ্রুপে ভাগ করে ফুটবল টুর্নামেন্টটি অনুষ্ঠিত হবে। প্রতিটি গ্রুপের চ্যাম্পিয়ন দল নিয়ে ঢাকায় হবে প্রতিযোগিতার চূড়ান্ত পর্ব।
            </p>
            <p>
              প্রথম আলোর আয়োজনে ও ইস্পাহানি গ্রুপের পৃষ্ঠপোষকতায় ২০২৩ সালে প্রথমবার অনুষ্ঠিত টুর্নামেন্টে ঢাকার ২১টি, চট্টগ্রামের ৮টি ও কুমিল্লার ৩টি বিশ্ববিদ্যালয়সহ মোট ৩২টি দল অংশ নেয়। ২০২৪ সালে দ্বিতীয়বারের টুর্নামেন্টে ঢাকার ২৪টি, চট্টগ্রামের ১০টি এবং খুলনা ও রাজশাহীর ৪টি করে মোট ৪২টি বিশ্ববিদ্যালয়ের ফুটবল দল অংশগ্রহণ করে। গত বছর তৃতীয়বারের টুর্নামেন্টে ঢাকার ২৮টি, চট্টগ্রামের ১০টি এবং খুলনা ও রাজশাহীর ৪টি করে মোট ৪৬টি বিশ্ববিদ্যালয়ের ফুটবল দল অংশগ্রহণ করে। আয়োজনটির সহযোগিতায় থাকছে বাংলাদেশ ফুটবল ফেডারেশন (বাফুফে) ও প্রচার সহযোগী এটিএন বাংলা।
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-5 border-t border-white/10 text-xs sm:text-sm">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="font-semibold text-[#ffcf4a] mb-1.5">
                ২০২৬ আসরের অঞ্চলভিত্তিক দল
              </div>
              <div className="text-slate-200/90 leading-relaxed">
                ঢাকা ৩২টি · চট্টগ্রাম ১০টি · রাজশাহী ৪টি · খুলনা ৪টি — মোট ৫০টি বিশ্ববিদ্যালয় (৮টি গ্রুপ)।
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="font-semibold text-[#22d3ee] mb-1.5">
                পূর্ববর্তী আসরসমূহ
              </div>
              <div className="text-slate-200/90 leading-relaxed">
                ২০২৩ (১ম): ৩২ দল · ২০২৪ (২য়): ৪২ দল · ২০২৫ (৩য়): ৪৬ দল · ২০২৬ (৪র্থ): ৫০ দল।
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="font-semibold text-[#b6ff3b] mb-1.5">
                আয়োজন ও সহযোগী
              </div>
              <div className="text-slate-200/90 leading-relaxed">
                আয়োজনে প্রথম আলো · পৃষ্ঠপোষক ইস্পাহানি গ্রুপ · সহযোগিতায় বাফুফে · প্রচার সহযোগী এটিএন বাংলা।
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Legend */}
      <div className="pub-legend">
        <span>গ্রুপ স্টেজ ও কোয়ার্টার ফাইনাল</span>
        <span>সেমিফাইনাল</span>
        <span>ফাইনাল</span>
      </div>

      {/* Footer */}
      <footer className="mt-8 border-t border-white/10 bg-[#060a1a]/90 backdrop-blur-md">
        <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-6 sm:py-7 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 px-2 py-1 rounded-lg bg-white border border-white/20 shadow-sm shrink-0 flex items-center justify-center">
              <img
                src={
                  state.logoId
                    ? getTeamLogoSrc(state.logoId)
                    : '/assets/aistudio/1794202427_cb821813.png'
                }
                alt={`${state.settings.titleLine1} ${state.settings.titleLine2}`}
                className="h-full w-auto object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="min-w-0">
              <div className="font-bangla-display text-sm font-bold text-white truncate">
                {state.settings.titleLine1} {state.settings.titleLine2}
              </div>
            </div>
          </div>

          <div className="space-y-1 text-xs text-slate-300/85">
            <div>আয়োজনে প্রথম আলো · পৃষ্ঠপোষক ইস্পাহানি গ্রুপ · সহযোগিতায় বাফুফে</div>
            <div className="text-[#8d97c4]">
              © ২০২৬ {state.settings.titleLine1} {state.settings.titleLine2}
            </div>
          </div>
        </div>
      </footer>

      {/* Big GOAL / WINNER Celebration Overlay (4.5 seconds) */}
      <AnimatePresence>
        {celebration && (
          <motion.div
            key={celebration.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={() => setCelebration(null)}
            role="status"
            aria-live="assertive"
            aria-label={
              celebration.kind === 'win'
                ? `বিজয়ী! ${celebration.team.name}`
                : `গোল! ${celebration.team.name}`
            }
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#040714]/82 backdrop-blur-md cursor-pointer"
          >
            <motion.div
              initial={{ scale: 0.72, y: 24, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.9, y: -16, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 22 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-white/20 bg-[#0b1128]/95 px-6 py-8 sm:px-10 sm:py-10 text-center shadow-[0_30px_90px_rgba(0,0,0,0.75)] cursor-default"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-12 opacity-45 blur-3xl"
                style={{
                  background: `radial-gradient(circle at 50% 35%, hsl(${celebration.team.hue} 90% 58%), transparent 65%)`,
                }}
              />

              <div className="relative z-10 flex flex-col items-center gap-4 sm:gap-5">
                <motion.div
                  initial={{ scale: 0.6 }}
                  animate={{ scale: [1, 1.07, 1] }}
                  transition={{ duration: 0.7, ease: 'easeOut' }}
                  className={`font-black text-5xl sm:text-7xl tracking-[0.1em] leading-none select-none bg-gradient-to-b bg-clip-text text-transparent ${
                    celebration.kind === 'win'
                      ? 'from-[#fff7c2] via-[#b6ff3b] to-[#22d3ee] drop-shadow-[0_8px_28px_rgba(182,255,59,0.45)]'
                      : 'from-[#fff7c2] via-[#ffcf4a] to-[#ff7b29] drop-shadow-[0_8px_28px_rgba(255,207,74,0.45)]'
                  }`}
                >
                  {celebration.kind === 'win'
                    ? celebration.matchNo === 49
                      ? 'CHAMPION!'
                      : 'WINNER!'
                    : 'GOAL!'}
                </motion.div>

                <div className="flex flex-col items-center gap-3">
                  {celebration.team.logo ? (
                    <div
                      className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-white p-2 shadow-[0_12px_36px_rgba(0,0,0,0.5)] border-2 flex items-center justify-center ${
                        celebration.kind === 'win' ? 'border-[#b6ff3b]/80' : 'border-[#ffcf4a]/70'
                      }`}
                    >
                      <img
                        src={getTeamLogoSrc(celebration.team.logo)}
                        alt={celebration.team.name}
                        className="w-full h-full object-contain"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  ) : (
                    <div
                      className="w-24 h-24 sm:w-28 sm:h-28 rounded-full grid place-items-center text-2xl sm:text-3xl font-extrabold text-white shadow-[0_12px_36px_rgba(0,0,0,0.5)] border-2 border-white/30"
                      style={{
                        background: `linear-gradient(135deg, hsl(${celebration.team.hue} 85% 60%), hsl(${celebration.team.hue + 40} 80% 40%))`,
                      }}
                    >
                      {celebration.team.short}
                    </div>
                  )}

                  <div className="space-y-1">
                    <div
                      className={`text-xs sm:text-sm font-semibold uppercase tracking-widest ${
                        celebration.kind === 'win' ? 'text-[#b6ff3b]' : 'text-[#ffcf4a]'
                      }`}
                    >
                      {celebration.kind === 'win'
                        ? celebration.matchNo === 49
                          ? '🏆 টুর্নামেন্ট চ্যাম্পিয়ন'
                          : '🏆 ম্যাচ বিজয়ী'
                        : 'গোল করেছে'}
                    </div>
                    <div className="font-bangla-display text-2xl sm:text-4xl font-extrabold text-white leading-tight text-balance">
                      {celebration.team.name}
                    </div>
                  </div>
                </div>

                <div className="mt-1 inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-2xl bg-white/[0.07] border border-white/12 px-4 py-2 text-xs sm:text-sm text-slate-200">
                  <span className="text-[#8d97c4] font-semibold">
                    {celebration.matchNo === 49
                      ? 'ফাইনাল · ম্যাচ ৪৯'
                      : `ম্যাচ ${toBn(celebration.matchNo)}`}
                  </span>
                  <span className="text-white/25">·</span>
                  <span className="font-semibold">
                    {celebration.teamAName}{' '}
                    <span className="text-[#ffcf4a] font-bold tabular-nums mx-1">
                      {toBn(celebration.scoreA)}
                      {celebration.scoreA === celebration.scoreB &&
                      isValidScore(celebration.penA) &&
                      isValidScore(celebration.penB)
                        ? ` (${toBn(celebration.penA)})`
                        : ''}{' '}
                      -{' '}
                      {toBn(celebration.scoreB)}
                      {celebration.scoreA === celebration.scoreB &&
                      isValidScore(celebration.penA) &&
                      isValidScore(celebration.penB)
                        ? ` (${toBn(celebration.penB)})`
                        : ''}
                    </span>{' '}
                    {celebration.teamBName}
                  </span>
                </div>
              </div>

              <motion.div
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: 4.5, ease: 'linear' }}
                style={{ transformOrigin: 'left' }}
                className="absolute bottom-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#22d3ee] via-[#ffcf4a] to-[#ff4fa3]"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
