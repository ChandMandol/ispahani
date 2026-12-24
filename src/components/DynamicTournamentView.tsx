import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, GitBranch, LayoutGrid, Trophy } from 'lucide-react';
import type {
  DynamicMatchDef,
  DynamicTournamentState,
  MatchRecord,
  TeamInfo,
} from '../types/tournament.ts';
import { getTeamLogoSrc, isValidScore, toBn } from '../utils/bracket.ts';
import {
  getDynamicWinnerIndex,
  getDynamicWinnerTeamId,
  resolveDynamicMatchTeams,
} from '../utils/dynamicBracket.ts';

interface CelebrationEvent {
  id: number;
  kind: 'goal' | 'win';
  matchNo: number;
  isFinal: boolean;
  team: TeamInfo;
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  penA?: number | null;
  penB?: number | null;
}

function TeamBadge({ team }: { team: TeamInfo | null }) {
  if (!team) return <span className="pub-av">?</span>;
  if (team.logo) {
    return (
      <span className="pub-av lg">
        <img src={getTeamLogoSrc(team.logo)} alt={team.name} referrerPolicy="no-referrer" />
      </span>
    );
  }
  return (
    <span
      className="pub-av"
      style={{
        background: `linear-gradient(135deg, hsl(${team.hue} 85% 62%), hsl(${team.hue + 40} 80% 42%))`,
      }}
    >
      {team.short}
    </span>
  );
}

const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

function formatMatchDate(raw?: string): string {
  if (!raw) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return raw;
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const monthName = BN_MONTHS[monthIdx] ?? m[2];
  return `${toBn(day)} ${monthName} ${toBn(m[1])}`;
}

function formatMatchTime(raw?: string): string {
  if (!raw) return '';
  const m = /^(\d{2}):(\d{2})$/.exec(raw);
  if (!m) return raw;
  const h = Number(m[1]);
  const min = m[2];
  const period = h < 6 ? 'রাত' : h < 12 ? 'সকাল' : h < 16 ? 'দুপুর' : h < 18 ? 'বিকাল' : 'সন্ধ্যা';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${period} ${toBn(h12)}:${toBn(min)}`;
}

function DynamicMatchCard({
  def,
  state,
  isFinal,
}: {
  def: DynamicMatchDef;
  state: DynamicTournamentState;
  isFinal: boolean;
}) {
  const [teamAId, teamBId] = resolveDynamicMatchTeams(def.matchNo, state.bracket, state.matches);
  const teamA = teamAId ? state.teams[teamAId] ?? null : null;
  const teamB = teamBId ? state.teams[teamBId] ?? null : null;
  const rec = state.matches[def.matchNo];
  const winnerIdx = getDynamicWinnerIndex(def.matchNo, state.bracket, state.matches);
  const done = Boolean(rec?.done) && winnerIdx !== null;
  const hasScore = isValidScore(rec?.sa) && isValidScore(rec?.sb);
  const isLive = hasScore && !done;

  const rowClass = (idx: 0 | 1) => {
    if (done) return winnerIdx === idx ? 'win' : 'lose';
    if (hasScore) return 'live';
    return '';
  };

  const hasPen =
    hasScore &&
    rec!.sa === rec!.sb &&
    isValidScore(rec?.pa) &&
    isValidScore(rec?.pb);

  return (
    <div className={`pub-m ${isFinal ? 'pub-fin' : ''} ${isLive ? 'livec' : ''}`}>
      <div className="pub-meta">
        {def.date || def.time ? (
          <>
            {def.date && <b>{formatMatchDate(def.date)}</b>}
            {def.date && def.time ? ', ' : ''}
            {formatMatchTime(def.time)}
          </>
        ) : (
          <b>{def.roundLabel}</b>
        )}
      </div>

      <div className={`pub-t ${teamA ? rowClass(0) : 'w'}`}>
        <TeamBadge team={teamA} />
        <span className="nm">
          {teamA
            ? teamA.name
            : def.sourceA.type === 'winner'
              ? `বিজয়ী, ম্যাচ ${toBn(def.sourceA.matchNo)}`
              : 'অনির্ধারিত'}
        </span>
        {teamA && isValidScore(rec?.sa) && (
          <span className="pub-sc">
            {toBn(rec.sa)}
            {hasPen ? `(${toBn(rec!.pa!)})` : ''}
          </span>
        )}
      </div>

      <div className="pub-num">
        <span>{isFinal ? `ফাইনাল · ম্যাচ ${toBn(def.matchNo)}` : `ম্যাচ ${toBn(def.matchNo)}`}</span>
        {done && <span className="fn">✓ শেষ</span>}
        {!done && hasScore && (
          <span className="lv">
            <i className="pub-dot" />
            লাইভ
          </span>
        )}
      </div>

      <div className={`pub-t ${teamB ? rowClass(1) : 'w'}`}>
        <TeamBadge team={teamB} />
        <span className="nm">
          {teamB
            ? teamB.name
            : def.sourceB.type === 'winner'
              ? `বিজয়ী, ম্যাচ ${toBn(def.sourceB.matchNo)}`
              : 'অনির্ধারিত'}
        </span>
        {teamB && isValidScore(rec?.sb) && (
          <span className="pub-sc">
            {toBn(rec.sb)}
            {hasPen ? `(${toBn(rec!.pb!)})` : ''}
          </span>
        )}
      </div>
      {def.venue && (
        <div className="text-[10px] text-[#8d97c4] text-center pt-1 px-1 truncate">
          📍 {def.venue}
        </div>
      )}
    </div>
  );
}

export default function DynamicTournamentView({
  slug,
  onNavigate,
}: {
  slug: string;
  onNavigate: (to: string) => void;
}) {
  const [state, setState] = useState<DynamicTournamentState | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [celebration, setCelebration] = useState<CelebrationEvent | null>(null);
  const [viewMode, setViewMode] = useState<'bracket' | 'cards'>('bracket');
  const [selectedRound, setSelectedRound] = useState<number | 'all'>('all');
  const prevMatchesRef = useRef<Record<number, MatchRecord> | null>(null);
  const lastUpdatedAtRef = useRef<string | null>(null);
  const bracketWrapRef = useRef<HTMLDivElement>(null);
  const bracketContentRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1200
  );
  const [contentSize, setContentSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const measure = () => {
      if (bracketWrapRef.current && bracketWrapRef.current.clientWidth > 0) {
        setContainerWidth(bracketWrapRef.current.clientWidth);
      } else {
        setContainerWidth(window.innerWidth);
      }
      if (bracketContentRef.current) {
        const w = bracketContentRef.current.scrollWidth;
        const h = bracketContentRef.current.scrollHeight;
        if (w > 0 && h > 0) {
          setContentSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
        }
      }
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && bracketWrapRef.current) ro.observe(bracketWrapRef.current);
    if (ro && bracketContentRef.current) ro.observe(bracketContentRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [state, viewMode]);

  useEffect(() => {
    let active = true;

    const fetchLatest = async () => {
      try {
        const res = await fetch(`/api/tournaments/${slug}`, { cache: 'no-store' });
        if (res.status === 404) {
          if (active) setNotFound(true);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as DynamicTournamentState;
        if (!active) return;
        if (lastUpdatedAtRef.current && data.updatedAt === lastUpdatedAtRef.current) return;
        lastUpdatedAtRef.current = data.updatedAt;
        setState(data);
      } catch {
        // retry on next 2s tick
      }
    };

    void fetchLatest();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void fetchLatest();
      }
    }, 2000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [slug]);

  const finalMatchNo = useMemo(() => {
    if (!state || state.bracket.length === 0) return null;
    return state.bracket[state.bracket.length - 1].matchNo;
  }, [state]);

  useEffect(() => {
    if (!state) return;
    if (prevMatchesRef.current === null) {
      prevMatchesRef.current = state.matches;
      return;
    }
    const prevMatches = prevMatchesRef.current;
    let detected: CelebrationEvent | null = null;

    for (const def of state.bracket) {
      const curr = state.matches[def.matchNo];
      if (!curr?.done || !isValidScore(curr.sa) || !isValidScore(curr.sb)) continue;
      const prev = prevMatches[def.matchNo];
      const wasDone =
        Boolean(prev?.done) &&
        getDynamicWinnerIndex(def.matchNo, state.bracket, prevMatches) !== null;
      const winnerIdx = getDynamicWinnerIndex(def.matchNo, state.bracket, state.matches);
      if (!wasDone && winnerIdx !== null) {
        const [teamAId, teamBId] = resolveDynamicMatchTeams(
          def.matchNo,
          state.bracket,
          state.matches
        );
        const teamA = teamAId ? state.teams[teamAId] ?? null : null;
        const teamB = teamBId ? state.teams[teamBId] ?? null : null;
        const winnerTeam = winnerIdx === 0 ? teamA : teamB;
        if (winnerTeam) {
          detected = {
            id: Date.now(),
            kind: 'win',
            matchNo: def.matchNo,
            isFinal: def.matchNo === finalMatchNo,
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

    if (!detected) {
      for (const def of state.bracket) {
        const curr = state.matches[def.matchNo];
        if (!curr || !isValidScore(curr.sa) || !isValidScore(curr.sb)) continue;
        const prev = prevMatches[def.matchNo];
        const prevSa = isValidScore(prev?.sa) ? prev.sa : 0;
        const prevSb = isValidScore(prev?.sb) ? prev.sb : 0;
        const diffA = curr.sa - prevSa;
        const diffB = curr.sb - prevSb;
        if (diffA > 0 || diffB > 0) {
          const [teamAId, teamBId] = resolveDynamicMatchTeams(
            def.matchNo,
            state.bracket,
            state.matches
          );
          const teamA = teamAId ? state.teams[teamAId] ?? null : null;
          const teamB = teamBId ? state.teams[teamBId] ?? null : null;
          const scorerSide: 0 | 1 = diffA >= diffB && diffA > 0 ? 0 : 1;
          const scoringTeam = scorerSide === 0 ? teamA : teamB;
          if (scoringTeam) {
            detected = {
              id: Date.now(),
              kind: 'goal',
              matchNo: def.matchNo,
              isFinal: def.matchNo === finalMatchNo,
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
    if (detected) setCelebration(detected);
  }, [state, finalMatchNo]);

  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(() => setCelebration(null), 4500);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCelebration(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [celebration]);

  const rounds = useMemo(() => {
    if (!state) return [];
    const grouped = new Map<number, { label: string; matches: DynamicMatchDef[] }>();
    for (const def of state.bracket) {
      const existing = grouped.get(def.roundIndex);
      if (existing) {
        existing.matches.push(def);
      } else {
        grouped.set(def.roundIndex, { label: def.roundLabel, matches: [def] });
      }
    }
    return Array.from(grouped.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, val]) => val);
  }, [state]);

  if (notFound) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 text-center">
        <div className="space-y-3">
          <h1 className="font-bangla-display text-xl font-bold text-white">
            টুর্নামেন্ট পাওয়া যায়নি
          </h1>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="min-h-[40px] px-4 rounded-xl bg-white/10 text-xs text-white cursor-pointer"
          >
            হোম পেজে যান
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-9 h-9 rounded-full border-2 border-cyan-400/40 border-t-cyan-300 animate-spin" />
      </div>
    );
  }

  const championId = finalMatchNo
    ? getDynamicWinnerTeamId(finalMatchNo, state.bracket, state.matches)
    : null;
  const championTeam = championId ? state.teams[championId] ?? null : null;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 w-full bg-[#060a1a]/88 backdrop-blur-md border-b border-white/10">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {state.logoDataUrl ? (
              <div className="h-9 px-2 py-1 rounded-lg bg-white border border-white/20 shrink-0 flex items-center">
                <img
                  src={state.logoDataUrl}
                  alt={state.title}
                  className="h-full w-auto object-contain"
                />
              </div>
            ) : (
              <Trophy className="w-6 h-6 text-[#ffcf4a] shrink-0" />
            )}
            <span className="font-bangla-display text-sm sm:text-base font-bold text-white truncate">
              {state.title}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="min-h-[36px] px-3 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
            >
              ড্যাশবোর্ড
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[36px] px-3 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-medium text-[#8d97c4] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              হোম
            </button>
          </div>
        </div>
      </header>

      <section className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pt-6 space-y-4">
        <div className="space-y-1">
          <div className="text-xs sm:text-sm font-medium text-[#ffcf4a]">{state.subtitle}</div>
          <h1 className="font-bangla-display text-2xl sm:text-4xl font-extrabold text-white">
            {state.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300">
            ভেন্যু: {state.venue} · {toBn(state.teamCount)} দল · নকআউট ব্র্যাকেট
          </p>
        </div>

        {state.bannerDataUrl && (
          <div className="relative aspect-[16/9] sm:aspect-[8/3] rounded-2xl overflow-hidden border border-white/12 bg-[#0b122c]">
            <img
              src={state.bannerDataUrl}
              alt={state.title}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {championTeam && (
          <div className="pub-champ max-w-md mx-auto shadow-lg">
            🏆 চ্যাম্পিয়ন: {championTeam.name}
          </div>
        )}

        {/* View Mode Switcher (Default: Flow Chart <-> Card View) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="inline-flex p-1 rounded-2xl bg-white/[0.05] border border-white/12 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setViewMode('bracket')}
              className={`flex-1 sm:flex-none min-h-[40px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'bracket'
                  ? 'bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white shadow-md'
                  : 'text-[#8d97c4] hover:text-white'
              }`}
            >
              <GitBranch className="w-4 h-4" />
              ফ্লো চার্ট
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`flex-1 sm:flex-none min-h-[40px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'cards'
                  ? 'bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white shadow-md'
                  : 'text-[#8d97c4] hover:text-white'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              কার্ড ভিউ
            </button>
          </div>

          {viewMode === 'cards' && rounds.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setSelectedRound('all')}
                className={`shrink-0 min-h-[36px] px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                  selectedRound === 'all'
                    ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                    : 'bg-white/[0.05] text-[#8d97c4] border-white/10 hover:text-white'
                }`}
              >
                সব রাউন্ড
              </button>
              {rounds.map((r, idx) => (
                <button
                  key={r.label}
                  type="button"
                  onClick={() => setSelectedRound(idx)}
                  className={`shrink-0 min-h-[36px] px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                    selectedRound === idx
                      ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                      : 'bg-white/[0.05] text-[#8d97c4] border-white/10 hover:text-white'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {viewMode === 'cards' ? (
        <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-6 space-y-8">
          {rounds
            .map((r, idx) => ({ ...r, idx }))
            .filter((r) => selectedRound === 'all' || r.idx === selectedRound)
            .map((round) => (
              <div key={round.label} className="space-y-3.5">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <h2 className="font-bangla-display text-base sm:text-lg font-bold text-[#ffcf4a]">
                    {round.label}
                  </h2>
                  <span className="text-xs text-[#8d97c4]">
                    {toBn(round.matches.length)}টি ম্যাচ
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {round.matches.map((def) => (
                    <DynamicMatchCard
                      key={def.matchNo}
                      def={def}
                      state={state}
                      isFinal={def.matchNo === finalMatchNo}
                    />
                  ))}
                </div>
              </div>
            ))}
        </main>
      ) : (
        /* Symmetric Two-Sided Knockout Bracket (Auto-fits screen width without zoom out) */
        <main ref={bracketWrapRef} className="flex-1 w-full mx-auto px-2 sm:px-5 py-6 overflow-hidden">
        {(() => {
          if (rounds.length === 0) return null;
          const finalRound = rounds[rounds.length - 1];
          const preRounds = rounds.slice(0, -1);

          const leftCols = preRounds
            .map((r) => ({
              key: `L-${r.label}`,
              label: r.label,
              matches: r.matches.slice(0, Math.ceil(r.matches.length / 2)),
            }))
            .filter((c) => c.matches.length > 0);

          const rightCols = [...preRounds]
            .reverse()
            .map((r) => ({
              key: `R-${r.label}`,
              label: r.label,
              matches: r.matches.slice(Math.ceil(r.matches.length / 2)),
            }))
            .filter((c) => c.matches.length > 0);

          const maxRows = Math.max(
            1,
            ...leftCols.map((c) => c.matches.length),
            ...rightCols.map((c) => c.matches.length)
          );
          const minHeightPx = Math.max(340, maxRows * 138);
          const totalCols = leftCols.length + 1 + rightCols.length;
          const estimatedWidth =
            (leftCols.length + rightCols.length) * 195 + 210 + Math.max(0, totalCols - 1) * 14;
          const naturalWidth = contentSize.w > 0 ? contentSize.w : estimatedWidth;
          const naturalHeight = contentSize.h > 0 ? contentSize.h : minHeightPx;
          const availableWidth = Math.max(240, containerWidth - 16);
          const scale =
            naturalWidth > availableWidth
              ? Math.max(0.22, availableWidth / naturalWidth)
              : 1;
          const isScaled = scale < 0.999;

          return (
            <div
              className="mx-auto"
              style={
                isScaled
                  ? {
                      width: Math.floor(naturalWidth * scale),
                      height: Math.ceil(naturalHeight * scale),
                    }
                  : { width: 'fit-content' }
              }
            >
              <div
                ref={bracketContentRef}
                className="flex items-stretch justify-center gap-3.5 w-max"
                style={{
                  minHeight: `${minHeightPx}px`,
                  ...(isScaled
                    ? {
                        transform: `scale(${scale})`,
                        transformOrigin: 'top left',
                      }
                    : {}),
                }}
              >
                {leftCols.map((col) => (
                  <div key={col.key} className="w-[195px] flex flex-col gap-3">
                    <div className="text-center">
                      <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-white/[0.06] border border-white/12 text-[#8d97c4]">
                        {col.label}
                      </span>
                    </div>
                    <div className="flex-1 flex flex-col justify-around gap-3">
                      {col.matches.map((def) => (
                        <DynamicMatchCard
                          key={def.matchNo}
                          def={def}
                          state={state}
                          isFinal={false}
                        />
                      ))}
                    </div>
                  </div>
                ))}

                {/* Center Final Column */}
                <div className="w-[210px] flex flex-col gap-3">
                  <div className="text-center">
                    <span className="inline-block px-3.5 py-1 rounded-full text-xs font-bold bg-[#ffcf4a]/15 border border-[#ffcf4a]/40 text-[#ffcf4a]">
                      {finalRound.label}
                    </span>
                  </div>
                  <div className="flex-1 flex flex-col items-center justify-center gap-4">
                    {state.trophyDataUrl ? (
                      <img
                        src={state.trophyDataUrl}
                        alt="ট্রফি"
                        className="w-24 h-28 object-contain drop-shadow-[0_12px_28px_rgba(255,207,74,0.35)]"
                      />
                    ) : (
                      <Trophy className="w-16 h-16 text-[#ffcf4a] drop-shadow-[0_10px_24px_rgba(255,207,74,0.4)]" />
                    )}

                    {finalRound.matches.map((def) => (
                      <div key={def.matchNo} className="w-full">
                        <DynamicMatchCard def={def} state={state} isFinal />
                      </div>
                    ))}

                    {championTeam && (
                      <div className="pub-champ w-full text-center shadow-lg">
                        🏆 চ্যাম্পিয়ন: {championTeam.name}
                      </div>
                    )}
                  </div>
                </div>

                {rightCols.map((col) => (
                  <div key={col.key} className="w-[195px] flex flex-col gap-3">
                    <div className="text-center">
                      <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-white/[0.06] border border-white/12 text-[#8d97c4]">
                        {col.label}
                      </span>
                    </div>
                    <div className="flex-1 flex flex-col justify-around gap-3">
                      {col.matches.map((def) => (
                        <DynamicMatchCard
                          key={def.matchNo}
                          def={def}
                          state={state}
                          isFinal={false}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </main>
      )}

      <footer className="mt-8 border-t border-white/10 bg-[#060a1a]/90 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#8d97c4]">
          <div className="font-bangla-display text-sm font-bold text-white">{state.title}</div>
          <div>আয়োজক: {state.ownerName}</div>
        </div>
      </footer>

      {/* Big GOAL / WINNER Celebration Overlay (4.5s) */}
      <AnimatePresence>
        {celebration && (
          <motion.div
            key={celebration.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={() => setCelebration(null)}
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
                      ? 'from-[#fff7c2] via-[#b6ff3b] to-[#22d3ee]'
                      : 'from-[#fff7c2] via-[#ffcf4a] to-[#ff7b29]'
                  }`}
                >
                  {celebration.kind === 'win'
                    ? celebration.isFinal
                      ? 'CHAMPION!'
                      : 'WINNER!'
                    : 'GOAL!'}
                </motion.div>

                {celebration.team.logo ? (
                  <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-white p-2 shadow-2xl border-2 border-[#ffcf4a]/70 flex items-center justify-center">
                    <img
                      src={getTeamLogoSrc(celebration.team.logo)}
                      alt={celebration.team.name}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : (
                  <div
                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-full grid place-items-center text-2xl sm:text-3xl font-extrabold text-white shadow-2xl border-2 border-white/30"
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
                      ? celebration.isFinal
                        ? '🏆 টুর্নামেন্ট চ্যাম্পিয়ন'
                        : '🏆 ম্যাচ বিজয়ী'
                      : 'গোল করেছে'}
                  </div>
                  <div className="font-bangla-display text-2xl sm:text-4xl font-extrabold text-white leading-tight">
                    {celebration.team.name}
                  </div>
                </div>

                <div className="inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-2xl bg-white/[0.07] border border-white/12 px-4 py-2 text-xs sm:text-sm text-slate-200">
                  <span className="text-[#8d97c4] font-semibold">
                    ম্যাচ {toBn(celebration.matchNo)}
                  </span>
                  <span className="text-white/25">·</span>
                  <span className="font-semibold">
                    {celebration.teamAName}{' '}
                    <span className="text-[#ffcf4a] font-bold tabular-nums mx-1">
                      {toBn(celebration.scoreA)} - {toBn(celebration.scoreB)}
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
