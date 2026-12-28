import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Clock, GitBranch, Home, LayoutGrid, Menu, QrCode, Share2, Table2, Trophy, Users, Volume2, VolumeX, X } from 'lucide-react';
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
  getMatchElapsedClock,
  getMatchElapsedMinutes,
  getMatchElapsedSeconds,
  getPlayerTournamentHistory,
  getTeamMatchPlayerStats,
  getTournamentTopScorers,
  resolveDynamicMatchTeams,
  type ComputedPlayerMatchStat,
} from '../utils/dynamicBracket.ts';
import { computeGroupStandings, describeGroupRankSource } from '../utils/groupKnockout.ts';
import { getPublicTournamentUrl } from '../utils/nativeApp.ts';
import TournamentQrModal from './TournamentQrModal.tsx';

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

const CONFETTI_PIECES = Array.from({ length: 24 }, (_, i) => ({
  id: i,
  left: `${(i * 4.2 + (i % 3) * 2) % 98}%`,
  delay: (i % 6) * 0.08,
  duration: 2.2 + (i % 5) * 0.35,
  color: ['#ffcf4a', '#22d3ee', '#ff4fa3', '#b6ff3b', '#7c5cff'][i % 5],
  rotate: (i % 2 === 0 ? 1 : -1) * (140 + (i % 4) * 60),
}));

function playCelebrationSound(kind: 'goal' | 'win', isFinal: boolean): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes =
      kind === 'win'
        ? isFinal
          ? [523.25, 659.25, 783.99, 1046.5]
          : [440, 554.37, 659.25, 880]
        : [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.38);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Ignore audio errors when autoplay is blocked
  }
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

function PitchPlayerNode({
  stat,
  hue,
  onClick,
}: {
  stat: ComputedPlayerMatchStat;
  hue: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-0.5 w-14 sm:w-16 select-none cursor-pointer group"
    >
      <div className="relative">
        <div
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-full grid place-items-center text-xs sm:text-sm font-extrabold text-white border-2 border-white/85 shadow-lg group-hover:scale-110 transition-transform"
          style={{
            background: `linear-gradient(135deg, hsl(${hue} 80% 52%), hsl(${hue + 35} 75% 36%))`,
          }}
        >
          {toBn(stat.player.jerseyNo)}
        </div>
        {stat.goals > 0 && (
          <span className="absolute -top-1.5 -right-1.5 text-[10px] bg-black/80 rounded-full px-1 border border-white/20">
            ⚽{stat.goals > 1 ? toBn(stat.goals) : ''}
          </span>
        )}
        {stat.yellowCards > 0 && (
          <span className="absolute -top-1.5 -left-1.5 text-[10px]">🟨</span>
        )}
        {stat.redCards > 0 && (
          <span className="absolute -bottom-1 -right-1 text-[10px]">🟥</span>
        )}
        {stat.subInMinute !== undefined && (
          <span
            title={`সাব ইন ${toBn(stat.subInMinute)}'`}
            className="absolute -bottom-1 -left-1 text-[9px] bg-emerald-500 text-slate-950 font-bold rounded-full px-1 leading-tight"
          >
            ↑
          </span>
        )}
      </div>
      <span className="text-[10px] sm:text-[11px] font-semibold text-white bg-black/55 px-1.5 py-0.5 rounded max-w-full truncate text-center leading-tight">
        {stat.player.name}
      </span>
      <span className="text-[9px] font-bold text-[#ffcf4a] bg-black/45 px-1 rounded leading-tight">
        {stat.player.position ?? 'CM'}
      </span>
    </button>
  );
}

type PitchLine = 'GK' | 'DEF' | 'MID' | 'FWD';

const POS_LINE_ORDER: Record<string, { line: PitchLine; order: number }> = {
  GK: { line: 'GK', order: 0 },
  LB: { line: 'DEF', order: 0 },
  CB: { line: 'DEF', order: 1 },
  DEF: { line: 'DEF', order: 1 },
  RB: { line: 'DEF', order: 2 },
  CDM: { line: 'MID', order: 0 },
  CM: { line: 'MID', order: 1 },
  MID: { line: 'MID', order: 1 },
  CAM: { line: 'MID', order: 2 },
  LW: { line: 'FWD', order: 0 },
  ST: { line: 'FWD', order: 1 },
  FWD: { line: 'FWD', order: 1 },
  RW: { line: 'FWD', order: 2 },
};

function getPitchLine(pos?: string): PitchLine {
  return (pos && POS_LINE_ORDER[pos]?.line) || 'MID';
}

function sortLinePlayers(players: ComputedPlayerMatchStat[]): ComputedPlayerMatchStat[] {
  return [...players].sort((a, b) => {
    const oa = POS_LINE_ORDER[a.player.position ?? 'CM']?.order ?? 1;
    const ob = POS_LINE_ORDER[b.player.position ?? 'CM']?.order ?? 1;
    return oa - ob;
  });
}

function getFormationLabel(playing: ComputedPlayerMatchStat[]): string {
  const def = playing.filter((s) => getPitchLine(s.player.position) === 'DEF').length;
  const mid = playing.filter((s) => getPitchLine(s.player.position) === 'MID').length;
  const fwd = playing.filter((s) => getPitchLine(s.player.position) === 'FWD').length;
  if (def + mid + fwd === 0) return '';
  return `${toBn(def)}-${toBn(mid)}-${toBn(fwd)}`;
}

function DynamicMatchCard({
  def,
  state,
  isFinal,
  nowMs,
  onInspect,
}: {
  def: DynamicMatchDef;
  state: DynamicTournamentState;
  isFinal: boolean;
  nowMs: number;
  onInspect: (matchNo: number) => void;
}) {
  const [teamAId, teamBId] = resolveDynamicMatchTeams(
    def.matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
  const teamA = teamAId ? state.teams[teamAId] ?? null : null;
  const teamB = teamBId ? state.teams[teamBId] ?? null : null;
  const rec = state.matches[def.matchNo];
  const isGroupMatch = def.stage === 'group';
  const winnerIdx = getDynamicWinnerIndex(
    def.matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
  const done =
    Boolean(rec?.done) &&
    (isGroupMatch ? isValidScore(rec?.sa) && isValidScore(rec?.sb) : winnerIdx !== null);
  const hasScore = isValidScore(rec?.sa) && isValidScore(rec?.sb);
  const isLive = hasScore && !done;

  const rowClass = (idx: 0 | 1) => {
    if (done) {
      if (isGroupMatch && rec?.sa === rec?.sb) return '';
      return winnerIdx === idx ? 'win' : 'lose';
    }
    if (hasScore) return 'live';
    return '';
  };

  const hasPen =
    hasScore &&
    rec!.sa === rec!.sb &&
    isValidScore(rec?.pa) &&
    isValidScore(rec?.pb);
  const elapsedClock = getMatchElapsedClock(rec, nowMs, state.halfMinutes ?? 45, state.etHalfMinutes ?? 15);

  return (
    <div
      onClick={() => onInspect(def.matchNo)}
      className={`pub-m cursor-pointer hover:border-cyan-400/50 transition-colors ${isFinal ? 'pub-fin' : ''} ${isLive ? 'livec' : ''}`}
    >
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
              : def.sourceA.type === 'group_rank'
                ? describeGroupRankSource(def.sourceA.groupId, def.sourceA.rank, state.groupConfig)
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
        {!done && (hasScore || rec?.startedAt || (rec?.elapsedSeconds ?? 0) > 0) && (
          <span className="lv tabular-nums">
            <i className="pub-dot" />
            {rec?.paused ? `⏸ ${elapsedClock}` : elapsedClock || 'লাইভ'}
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
              : def.sourceB.type === 'group_rank'
                ? describeGroupRankSource(def.sourceB.groupId, def.sourceB.rank, state.groupConfig)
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
      {(teamA || teamB) && (
        <div className="text-[10px] text-cyan-300/85 text-center pt-1 font-medium">
          লাইনআপ ও মাঠ দেখুন →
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
  const [viewMode, setViewMode] = useState<'bracket' | 'cards' | 'standings'>('bracket');
  const [selectedRound, setSelectedRound] = useState<number | 'all'>('all');
  const [selectedMatchNo, setSelectedMatchNo] = useState<number | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<{ teamId: string; playerId: string } | null>(
    null
  );
  const [modalTab, setModalTab] = useState<'pitch' | 'timeline'>('pitch');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const prevMatchesRef = useRef<Record<number, MatchRecord> | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const lastUpdatedAtRef = useRef<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('khelalive_sound_muted') === '1';
    } catch {
      return false;
    }
  });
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
    if (!soundMuted) {
      playCelebrationSound(celebration.kind, celebration.isFinal);
    }
    const timer = window.setTimeout(() => setCelebration(null), 4500);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCelebration(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [celebration, soundMuted]);

  const rounds = useMemo(() => {
    if (!state) return [];
    const grouped = new Map<string, { label: string; matches: DynamicMatchDef[] }>();
    for (const def of state.bracket) {
      const key =
        def.stage === 'group'
          ? `g:${def.groupId ?? 'g'}`
          : `k:${def.roundIndex}`;
      const label =
        def.stage === 'group'
          ? state.groupConfig?.groups.find((g) => g.id === def.groupId)?.name ?? 'গ্রুপ পর্ব'
          : def.roundLabel;
      const existing = grouped.get(key);
      if (existing) {
        existing.matches.push(def);
      } else {
        grouped.set(key, { label, matches: [def] });
      }
    }
    return Array.from(grouped.values());
  }, [state]);

  const knockoutRounds = useMemo(() => {
    if (!state) return [];
    const sourceDefs =
      state.format === 'group_knockout'
        ? state.bracket.filter((d) => d.stage !== 'group')
        : state.bracket;
    const grouped = new Map<number, { label: string; matches: DynamicMatchDef[] }>();
    for (const def of sourceDefs) {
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
    ? getDynamicWinnerTeamId(finalMatchNo, state.bracket, state.matches, new Set(), state.groupConfig)
    : null;
  const championTeam = championId ? state.teams[championId] ?? null : null;

  return (
    <div className="min-h-screen flex flex-col pb-16 sm:pb-0">
      <header className="sticky top-0 z-40 w-full bg-[#060913]/92 backdrop-blur-xl border-b border-white/10">
        <div className="max-w-[1200px] mx-auto px-3 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="মেনু খুলুন"
              className="sm:hidden min-h-[34px] min-w-[34px] p-1.5 rounded-xl border border-white/12 bg-white/[0.06] text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              aria-label="হোম"
              className="sm:hidden min-h-[34px] min-w-[34px] p-1.5 rounded-xl bg-white/[0.06] border border-white/12 text-white inline-flex items-center justify-center active:scale-95 transition-transform cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            {state.logoDataUrl ? (
              <div className="h-8 sm:h-9 px-1.5 sm:px-2 py-1 rounded-lg bg-white border border-white/20 shrink-0 flex items-center">
                <img
                  src={state.logoDataUrl}
                  alt={state.title}
                  className="h-full w-auto object-contain"
                />
              </div>
            ) : (
              <img
                src="/logo.png"
                alt="KhelaLive"
                className="h-8 sm:h-9 w-auto object-contain rounded-lg shrink-0"
              />
            )}
            <span className="font-bangla-display text-xs sm:text-base font-bold text-white truncate">
              {state.title}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSoundMuted((prev) => {
                  const next = !prev;
                  try {
                    localStorage.setItem('khelalive_sound_muted', next ? '1' : '0');
                  } catch {
                    // ignore
                  }
                  return next;
                });
              }}
              title={soundMuted ? 'সাউন্ড চালু করুন' : 'সাউন্ড মিউট করুন'}
              className="min-h-[34px] sm:min-h-[36px] px-2 sm:px-2.5 rounded-xl border border-white/15 bg-white/[0.06] text-[11px] sm:text-xs font-medium text-white hover:bg-white/10 cursor-pointer inline-flex items-center gap-1"
            >
              {soundMuted ? (
                <VolumeX className="w-3.5 h-3.5 text-rose-300" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
              )}
              <span className="hidden sm:inline">{soundMuted ? 'মিউট' : 'সাউন্ড'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              aria-label="QR কোড"
              className="min-h-[34px] sm:min-h-[36px] px-2 sm:px-2.5 rounded-xl border border-[#a3e635]/35 bg-[#a3e635]/15 text-[11px] sm:text-xs font-bold text-[#a3e635] hover:bg-[#a3e635]/25 inline-flex items-center gap-1 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">QR কোড</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const url = getPublicTournamentUrl(state.slug);
                if (navigator.share) {
                  navigator.share({ title: state.title, url }).catch(() => {});
                } else {
                  navigator.clipboard?.writeText(url).catch(() => {});
                }
              }}
              aria-label="শেয়ার করুন"
              className="sm:hidden min-h-[34px] min-w-[34px] p-1.5 rounded-xl border border-white/15 bg-white/[0.06] text-[#a3e635] inline-flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="hidden sm:inline-flex min-h-[36px] px-3 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-medium text-white hover:bg-white/10 cursor-pointer items-center"
            >
              ড্যাশবোর্ড
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="hidden sm:inline-flex min-h-[36px] px-3 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-medium text-[#8d97c4] hover:text-white items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              হোম
            </button>
          </div>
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
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 340, damping: 32 }}
              className="fixed inset-y-0 left-0 w-72 max-w-[82vw] bg-[#0b1128] border-r border-white/15 p-5 flex flex-col justify-between shadow-2xl"
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                  <span className="font-bangla-display text-sm font-bold text-white truncate">
                    {state.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-2 rounded-xl bg-white/[0.06] text-white cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <nav className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate('/dashboard');
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-semibold text-white flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <LayoutGrid className="w-4 h-4 text-cyan-300" />
                    আমার ড্যাশবোর্ড
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate('/');
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-medium text-slate-200 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4 text-[#ffcf4a]" />
                    হোম পেজ
                  </button>
                </nav>
              </div>
              <div className="text-[11px] text-[#8d97c4] border-t border-white/10 pt-3">
                আয়োজক: {state.ownerName}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <section className="max-w-[1200px] w-full mx-auto px-3 sm:px-6 pt-3 sm:pt-5 space-y-3 sm:space-y-4">
        {/* Stadium Hero Banner Card */}
        <div className="relative overflow-hidden rounded-3xl border border-[#a3e635]/25 bg-gradient-to-br from-[#0e2618] via-[#0c1622] to-[#080d18] p-4 sm:p-6 shadow-xl space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {state.subtitle && (
              <span className="px-3 py-0.5 rounded-full bg-[#a3e635] text-slate-950 text-[11px] font-extrabold">
                {state.subtitle}
              </span>
            )}
            <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-semibold text-slate-200">
              {toBn(state.teamCount)} দল
            </span>
          </div>
          <h1 className="font-bangla-display text-2xl sm:text-4xl font-extrabold text-white leading-tight">
            {state.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300">
            ভেন্যু: {state.venue} · {state.format === 'group_knockout' ? 'গ্রুপ + নকআউট' : 'নকআউট ব্র্যাকেট'}
          </p>
        </div>

        {/* Featured Live Match Progress Card (using existing live match data) */}
        {(() => {
          const liveDef = state.bracket.find((d) => {
            const r = state.matches[d.matchNo];
            if (!r || r.done) return false;
            return Boolean(r.startedAt || (r.elapsedSeconds ?? 0) > 0 || (isValidScore(r.sa) && isValidScore(r.sb)));
          });
          if (!liveDef) return null;
          const liveRec = state.matches[liveDef.matchNo]!;
          const [tAId, tBId] = resolveDynamicMatchTeams(
            liveDef.matchNo,
            state.bracket,
            state.matches,
            new Set(),
            state.groupConfig
          );
          const tA = tAId ? state.teams[tAId] ?? null : null;
          const tB = tBId ? state.teams[tBId] ?? null : null;
          const liveClock = getMatchElapsedClock(
            liveRec,
            nowMs,
            state.halfMinutes ?? 45,
            state.etHalfMinutes ?? 15
          );
          const totalSec = getMatchElapsedSeconds(liveRec, nowMs);
          const halfSec = Math.max(5, Math.min(60, Math.floor(state.halfMinutes ?? 45))) * 60;
          const fullSec = halfSec * 2;
          let pct = 0;
          if (liveRec.period === 'HT') {
            pct = 50;
          } else if (
            liveRec.period === 'FT' ||
            liveRec.period === 'ET1' ||
            liveRec.period === 'ET_HT' ||
            liveRec.period === 'ET2' ||
            liveRec.period === 'PEN'
          ) {
            pct = 100;
          } else if (liveRec.period === '2H') {
            pct = Math.min(100, Math.max(50, (totalSec / fullSec) * 100));
          } else {
            pct = Math.min(50, Math.max(0, (totalSec / fullSec) * 100));
          }
          return (
            <div
              onClick={() => setSelectedMatchNo(liveDef.matchNo)}
              className="rounded-3xl border border-white/12 bg-[#0c1322]/95 p-4 sm:p-5 space-y-4 shadow-xl cursor-pointer hover:border-[#a3e635]/40 transition-colors"
            >
              <div className="flex justify-center">
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#a3e635] text-slate-950 text-[11px] font-extrabold tabular-nums">
                  <span
                    className={`w-2 h-2 rounded-full bg-slate-950 ${
                      liveRec.paused || liveRec.period === 'FT' ? '' : 'animate-pulse'
                    }`}
                  />
                  {liveRec.period === 'FT'
                    ? 'FULL TIME'
                    : `LIVE · ${liveRec.paused ? `⏸ ${liveClock}` : liveClock || 'লাইভ'}`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-center">
                <div className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                  <TeamBadge team={tA} />
                  <span className="text-xs sm:text-sm font-bold text-white truncate max-w-full">
                    {tA?.name ?? 'দল ১'}
                  </span>
                </div>
                <div className="text-3xl sm:text-4xl font-black text-white tabular-nums px-2">
                  {toBn(liveRec.sa ?? 0)} - {toBn(liveRec.sb ?? 0)}
                </div>
                <div className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                  <TeamBadge team={tB} />
                  <span className="text-xs sm:text-sm font-bold text-white truncate max-w-full">
                    {tB?.name ?? 'দল ২'}
                  </span>
                </div>
              </div>
              <div className="space-y-1.5 pt-1">
                <div className="relative h-1.5 rounded-full bg-white/12">
                  <div
                    className="h-full rounded-full bg-[#a3e635] transition-all duration-700 ease-linear"
                    style={{ width: `${pct.toFixed(2)}%` }}
                  />
                  <span
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 text-xs leading-none transition-all duration-700 ease-linear"
                    style={{ left: `${pct.toFixed(2)}%` }}
                  >
                    ⚽
                  </span>
                </div>
                <div className="flex justify-between text-[10px] text-[#8d97c4]">
                  <span>১ম অর্ধ</span>
                  <span>২য় অর্ধ</span>
                </div>
              </div>
            </div>
          );
        })()}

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

        {/* View Mode Switcher (Underline Sports App Tabs) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-b border-white/10">
          <div className="flex items-center gap-4 sm:gap-6 w-full sm:w-auto overflow-x-auto">
            <button
              type="button"
              onClick={() => setViewMode('bracket')}
              className={`min-h-[42px] pb-2 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap border-b-2 ${
                viewMode === 'bracket'
                  ? 'border-[#a3e635] text-white'
                  : 'border-transparent text-[#8d97c4] hover:text-white'
              }`}
            >
              <GitBranch className={`w-3.5 h-3.5 ${viewMode === 'bracket' ? 'text-[#a3e635]' : ''}`} />
              ফ্লো চার্ট
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`min-h-[42px] pb-2 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap border-b-2 ${
                viewMode === 'cards'
                  ? 'border-[#a3e635] text-white'
                  : 'border-transparent text-[#8d97c4] hover:text-white'
              }`}
            >
              <LayoutGrid className={`w-3.5 h-3.5 ${viewMode === 'cards' ? 'text-[#a3e635]' : ''}`} />
              কার্ড ভিউ
            </button>
            {state.format === 'group_knockout' && state.groupConfig && (
              <button
                type="button"
                onClick={() => setViewMode('standings')}
                className={`min-h-[42px] pb-2 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap border-b-2 ${
                  viewMode === 'standings'
                    ? 'border-[#a3e635] text-white'
                    : 'border-transparent text-[#8d97c4] hover:text-white'
                }`}
              >
                <Table2 className={`w-3.5 h-3.5 ${viewMode === 'standings' ? 'text-[#a3e635]' : ''}`} />
                পয়েন্ট টেবিল
              </button>
            )}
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

      {viewMode === 'standings' && state.groupConfig ? (
        <section className="max-w-[1200px] w-full mx-auto px-3 sm:px-6 pt-4 pb-8 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {state.groupConfig.groups.map((grp) => {
            const standings = computeGroupStandings(
              grp,
              state.bracket,
              state.matches,
              state.groupConfig!
            );
            return (
              <div
                key={grp.id}
                className="rounded-2xl border border-white/12 bg-[#0e142d]/90 p-4 space-y-3 overflow-hidden"
              >
                <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                  <h3 className="font-bangla-display text-base font-bold text-[#ffcf4a]">
                    {grp.name}
                  </h3>
                  <span className="text-[11px] text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 rounded-full">
                    শীর্ষ {toBn(state.groupConfig!.qualifiersPerGroup)} দল নকআউটে
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="text-[#8d97c4] border-b border-white/10">
                        <th className="py-2 pr-2">#</th>
                        <th className="py-2 pr-2">দল</th>
                        <th className="py-2 px-1.5 text-center">MP</th>
                        <th className="py-2 px-1.5 text-center">W</th>
                        <th className="py-2 px-1.5 text-center">D</th>
                        <th className="py-2 px-1.5 text-center">L</th>
                        <th className="py-2 px-1.5 text-center">GD</th>
                        <th className="py-2 pl-2 text-right text-[#ffcf4a]">Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {standings.map((row) => {
                        const team = state.teams[row.teamId];
                        const qualified = row.rank <= state.groupConfig!.qualifiersPerGroup;
                        return (
                          <tr
                            key={row.teamId}
                            className={`border-b border-white/[0.06] last:border-b-0 ${
                              qualified ? 'bg-emerald-500/[0.07]' : ''
                            }`}
                          >
                            <td className="py-2 pr-2 font-bold tabular-nums">
                              <span
                                className={
                                  qualified ? 'text-emerald-300' : 'text-[#8d97c4]'
                                }
                              >
                                {toBn(row.rank)}
                              </span>
                            </td>
                            <td className="py-2 pr-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <TeamBadge team={team ?? null} />
                                <span className="font-semibold text-white truncate max-w-[130px] sm:max-w-none">
                                  {team?.name ?? row.teamId}
                                </span>
                              </div>
                            </td>
                            <td className="py-2 px-1.5 text-center tabular-nums text-slate-200">
                              {toBn(row.played)}
                            </td>
                            <td className="py-2 px-1.5 text-center tabular-nums text-emerald-300">
                              {toBn(row.won)}
                            </td>
                            <td className="py-2 px-1.5 text-center tabular-nums text-slate-300">
                              {toBn(row.drawn)}
                            </td>
                            <td className="py-2 px-1.5 text-center tabular-nums text-rose-300">
                              {toBn(row.lost)}
                            </td>
                            <td className="py-2 px-1.5 text-center tabular-nums text-slate-200">
                              {row.gd > 0 ? `+${toBn(row.gd)}` : toBn(row.gd)}
                            </td>
                            <td className="py-2 pl-2 text-right font-extrabold tabular-nums text-[#ffcf4a]">
                              {toBn(row.points)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </section>
      ) : viewMode === 'cards' ? (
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
                      nowMs={nowMs}
                      onInspect={setSelectedMatchNo}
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
          if (knockoutRounds.length === 0) return null;
          const finalRound = knockoutRounds[knockoutRounds.length - 1];
          const preRounds = knockoutRounds.slice(0, -1);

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
                          nowMs={nowMs}
                          onInspect={setSelectedMatchNo}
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
                        <DynamicMatchCard
                          def={def}
                          state={state}
                          isFinal
                          nowMs={nowMs}
                          onInspect={setSelectedMatchNo}
                        />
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
                          nowMs={nowMs}
                          onInspect={setSelectedMatchNo}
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

      {/* Top Scorers Leaderboard */}
      {(() => {
        const scorers = getTournamentTopScorers(state);
        if (scorers.length === 0) return null;
        return (
          <section className="max-w-[960px] w-full mx-auto px-4 sm:px-6 pb-8">
            <div className="rounded-2xl border border-white/12 bg-[#0e142d]/85 p-4 sm:p-6 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <h2 className="font-bangla-display text-base sm:text-lg font-bold text-[#ffcf4a]">
                  ⚽ সর্বোচ্চ গোলদাতা
                </h2>
                <span className="text-xs text-[#8d97c4]">টুর্নামেন্ট গোল সংখ্যা</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {scorers.slice(0, 9).map((item, idx) => (
                  <button
                    type="button"
                    key={`${item.team.id}:${item.player.id}`}
                    onClick={() =>
                      setSelectedPlayer({ teamId: item.team.id, playerId: item.player.id })
                    }
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 px-3 py-2 text-xs text-left cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">
                        {toBn(idx + 1)}. #{toBn(item.player.jerseyNo)} {item.player.name}
                      </div>
                      <div className="text-[11px] text-[#8d97c4] truncate">{item.team.name}</div>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-lg bg-[#ffcf4a]/15 text-[#ffcf4a] font-bold tabular-nums">
                      {toBn(item.goals)} গোল
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        );
      })()}

      {/* Match Details & Playing Lineup Modal */}
      {selectedMatchNo !== null && (() => {
        const def = state.bracket.find((b) => b.matchNo === selectedMatchNo);
        if (!def) return null;
        const [teamAId, teamBId] = resolveDynamicMatchTeams(
          def.matchNo,
          state.bracket,
          state.matches
        );
        const teamA = teamAId ? state.teams[teamAId] ?? null : null;
        const teamB = teamBId ? state.teams[teamBId] ?? null : null;
        const rec = state.matches[def.matchNo];
        const elapsed = getMatchElapsedMinutes(rec, nowMs);
        const elapsedClock = getMatchElapsedClock(rec, nowMs, state.halfMinutes ?? 45, state.etHalfMinutes ?? 15);
        const statsA = getTeamMatchPlayerStats(teamA, rec?.lineupA, rec?.events, elapsed);
        const statsB = getTeamMatchPlayerStats(teamB, rec?.lineupB, rec?.events, elapsed);

        return (
          <div
            onClick={() => setSelectedMatchNo(null)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#040714]/80 backdrop-blur-md"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/15 bg-[#0b1128] p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <div className="text-xs font-semibold text-[#ffcf4a]">
                    ম্যাচ {toBn(def.matchNo)} · {def.roundLabel}
                  </div>
                  <div className="text-xs text-[#8d97c4] mt-0.5">
                    {def.date ? formatMatchDate(def.date) : ''}
                    {def.date && def.time ? ', ' : ''}
                    {def.time ? formatMatchTime(def.time) : ''}
                    {def.venue ? ` · 📍 ${def.venue}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMatchNo(null)}
                  className="p-2 rounded-xl bg-white/[0.06] text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 flex items-center justify-between gap-3 text-center">
                <div className="flex-1 font-bangla-display text-sm sm:text-base font-bold text-white truncate">
                  {teamA?.name ?? 'অনির্ধারিত'}
                </div>
                <div className="px-4 py-1.5 rounded-xl bg-[#060a1a] border border-white/15 shrink-0 space-y-0.5">
                  <div className="text-xl sm:text-2xl font-extrabold text-[#ffcf4a] tabular-nums">
                    {isValidScore(rec?.sa) && isValidScore(rec?.sb)
                      ? `${toBn(rec!.sa!)} - ${toBn(rec!.sb!)}`
                      : 'বনাম'}
                  </div>
                  {(elapsed > 0 || elapsedClock) && (
                    <div className="text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3" />
                      {rec?.done
                        ? `শেষ (${elapsedClock || `${toBn(elapsed)}'`})`
                        : rec?.paused
                          ? `বিরতি ${elapsedClock}`
                          : `চলছে ${elapsedClock}`}
                    </div>
                  )}
                </div>
                <div className="flex-1 font-bangla-display text-sm sm:text-base font-bold text-white truncate">
                  {teamB?.name ?? 'অনির্ধারিত'}
                </div>
              </div>

              {/* Modal Tabs: Lineup Pitch vs Timeline */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white/[0.05] border border-white/10">
                <button
                  type="button"
                  onClick={() => setModalTab('pitch')}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                    modalTab === 'pitch'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-[#8d97c4] hover:text-white'
                  }`}
                >
                  লাইনআপ (মাঠ)
                </button>
                <button
                  type="button"
                  onClick={() => setModalTab('timeline')}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                    modalTab === 'timeline'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-[#8d97c4] hover:text-white'
                  }`}
                >
                  টাইমলাইন ও মিনিট
                </button>
              </div>

              {modalTab === 'pitch' ? (
                (() => {
                  const playingA = statsA.filter((s) => s.status === 'playing');
                  const playingB = statsB.filter((s) => s.status === 'playing');
                  const benchA = statsA.filter((s) => s.status !== 'playing');
                  const benchB = statsB.filter((s) => s.status !== 'playing');
                  const formA = getFormationLabel(playingA);
                  const formB = getFormationLabel(playingB);

                  const rowsA = (['GK', 'DEF', 'MID', 'FWD'] as const)
                    .map((pos) => ({
                      pos,
                      players: sortLinePlayers(
                        playingA.filter((s) => getPitchLine(s.player.position) === pos)
                      ),
                    }))
                    .filter((r) => r.players.length > 0);

                  const rowsB = (['FWD', 'MID', 'DEF', 'GK'] as const)
                    .map((pos) => ({
                      pos,
                      players: sortLinePlayers(
                        playingB.filter((s) => getPitchLine(s.player.position) === pos)
                      ),
                    }))
                    .filter((r) => r.players.length > 0);

                  return (
                    <div className="space-y-4">
                      {/* Green Football Pitch */}
                      <div
                        className="relative rounded-2xl overflow-hidden border-2 border-white/30 shadow-xl"
                        style={{
                          background:
                            'repeating-linear-gradient(180deg, #2d6a3e 0px, #2d6a3e 36px, #275e36 36px, #275e36 72px)',
                        }}
                      >
                        {/* Top Team Header */}
                        <div className="relative z-10 flex items-center justify-between px-3.5 py-2 bg-black/35 border-b border-white/20">
                          <div className="flex items-center gap-2 min-w-0">
                            <TeamBadge team={teamA} />
                            <span className="text-xs sm:text-sm font-bold text-white truncate">
                              {teamA?.name ?? 'দল ১'}
                            </span>
                          </div>
                          {formA && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-950/80 border border-white/20 text-[11px] font-bold text-emerald-200 shrink-0">
                              {formA}
                            </span>
                          )}
                        </div>

                        {/* Top Penalty Box */}
                        <div className="relative min-h-[210px] py-4 px-2 flex flex-col justify-around gap-3 border-b-2 border-white/35">
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-44 sm:w-56 h-16 border-x-2 border-b-2 border-white/30"
                          />
                          {rowsA.length === 0 ? (
                            <div className="text-center text-xs text-white/75 py-8">
                              খেলোয়াড় এখনো যোগ করা হয়নি
                            </div>
                          ) : (
                            rowsA.map((row) => (
                              <div
                                key={row.pos}
                                className="relative z-10 flex items-center justify-around gap-1 flex-wrap"
                              >
                                {row.players.map((st) => (
                                  <PitchPlayerNode
                                    key={st.player.id}
                                    stat={st}
                                    hue={teamA?.hue ?? 200}
                                    onClick={() =>
                                      teamA &&
                                      setSelectedPlayer({ teamId: teamA.id, playerId: st.player.id })
                                    }
                                  />
                                ))}
                              </div>
                            ))
                          )}
                        </div>

                        {/* Center Circle */}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-24 h-24 rounded-full border-2 border-white/30"
                        />

                        {/* Bottom Half (Team B) */}
                        <div className="relative min-h-[210px] py-4 px-2 flex flex-col justify-around gap-3">
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 w-44 sm:w-56 h-16 border-x-2 border-t-2 border-white/30"
                          />
                          {rowsB.length === 0 ? (
                            <div className="text-center text-xs text-white/75 py-8">
                              খেলোয়াড় এখনো যোগ করা হয়নি
                            </div>
                          ) : (
                            rowsB.map((row) => (
                              <div
                                key={row.pos}
                                className="relative z-10 flex items-center justify-around gap-1 flex-wrap"
                              >
                                {row.players.map((st) => (
                                  <PitchPlayerNode
                                    key={st.player.id}
                                    stat={st}
                                    hue={teamB?.hue ?? 340}
                                    onClick={() =>
                                      teamB &&
                                      setSelectedPlayer({ teamId: teamB.id, playerId: st.player.id })
                                    }
                                  />
                                ))}
                              </div>
                            ))
                          )}
                        </div>

                        {/* Bottom Team Header */}
                        <div className="relative z-10 flex items-center justify-between px-3.5 py-2 bg-black/35 border-t border-white/20">
                          <div className="flex items-center gap-2 min-w-0">
                            <TeamBadge team={teamB} />
                            <span className="text-xs sm:text-sm font-bold text-white truncate">
                              {teamB?.name ?? 'দল ২'}
                            </span>
                          </div>
                          {formB && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-950/80 border border-white/20 text-[11px] font-bold text-emerald-200 shrink-0">
                              {formB}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Bench & Substituted Out Section (just like reference image) */}
                      {(benchA.length > 0 || benchB.length > 0) && (
                        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                          <div className="text-center text-xs font-bold text-white uppercase tracking-wider">
                            বেঞ্চ ও সাবস্টিটিউট
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {[
                              { team: teamA, list: benchA },
                              { team: teamB, list: benchB },
                            ].map(({ team, list }, idx) => (
                              <div key={team?.id ?? idx} className="space-y-1.5">
                                <div className="text-[11px] font-semibold text-[#8d97c4] border-b border-white/10 pb-1">
                                  {team?.name ?? 'দল'}
                                </div>
                                {list.length === 0 ? (
                                  <div className="text-[11px] text-[#8d97c4]">কেউ নেই</div>
                                ) : (
                                  list.map((st) => (
                                    <button
                                      type="button"
                                      key={st.player.id}
                                      onClick={() =>
                                        team &&
                                        setSelectedPlayer({
                                          teamId: team.id,
                                          playerId: st.player.id,
                                        })
                                      }
                                      className="w-full flex items-center justify-between gap-2 text-xs bg-white/[0.04] hover:bg-white/[0.09] rounded-lg px-2.5 py-1.5 text-left cursor-pointer transition-colors"
                                    >
                                      <span className="truncate text-slate-200">
                                        <b className="text-cyan-300 mr-1">
                                          #{toBn(st.player.jerseyNo)}
                                        </b>
                                        {st.player.name}
                                        <span className="ml-1.5 text-[10px] text-[#8d97c4]">
                                          ({st.player.position ?? 'CM'})
                                        </span>
                                      </span>
                                      <span className="shrink-0 text-[10px] font-semibold">
                                        {st.status === 'subbed_out' ? (
                                          <span className="text-amber-300">
                                            ↓ {toBn(st.subOutMinute ?? 0)}&apos; ({toBn(st.minutesPlayed)}&apos;)
                                          </span>
                                        ) : st.status === 'red' ? (
                                          <span className="text-rose-300">🟥 লাল কার্ড</span>
                                        ) : (
                                          <span className="text-[#8d97c4]">বেঞ্চ</span>
                                        )}
                                      </span>
                                    </button>
                                  ))
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : (
                <div className="space-y-4">
                  {/* Man of the Match Badge */}
                  {rec?.motm && (() => {
                    const mTeam = state.teams[rec.motm.teamId];
                    const mPlayer = mTeam?.players?.find((x) => x.id === rec.motm?.playerId);
                    if (!mTeam || !mPlayer) return null;
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPlayer({ teamId: mTeam.id, playerId: mPlayer.id })
                        }
                        className="w-full rounded-2xl border border-[#ffcf4a]/40 bg-gradient-to-r from-[#ffcf4a]/15 via-amber-500/10 to-transparent px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-[#ffcf4a]/70 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-lg">⭐</span>
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#ffcf4a]">
                              ম্যান অব দ্য ম্যাচ
                            </div>
                            <div className="text-xs sm:text-sm font-bold text-white truncate">
                              #{toBn(mPlayer.jerseyNo)} {mPlayer.name}{' '}
                              <span className="text-[#8d97c4] font-normal">({mTeam.name})</span>
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] text-cyan-300 shrink-0">প্রোফাইল →</span>
                      </button>
                    );
                  })()}

                  {/* Timeline & Player Minutes */}
                  {(rec?.events ?? []).length > 0 && (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-[#ffcf4a]">ম্যাচ ইভেন্ট টাইমলাইন</div>
                      <div className="space-y-1.5">
                        {(rec?.events ?? []).map((ev) => {
                          const t = state.teams[ev.teamId];
                          const p = t?.players?.find((x) => x.id === ev.playerId);
                          const pIn = ev.inPlayerId
                            ? t?.players?.find((x) => x.id === ev.inPlayerId)
                            : undefined;
                          const pAssist = ev.assistPlayerId
                            ? t?.players?.find((x) => x.id === ev.assistPlayerId)
                            : undefined;
                          const icon =
                            ev.type === 'goal'
                              ? '⚽ গোল'
                              : ev.type === 'yellow'
                                ? '🟨 হলুদ কার্ড'
                                : ev.type === 'red'
                                  ? '🟥 লাল কার্ড'
                                  : '🔄 সাব';
                          return (
                            <div
                              key={ev.id}
                              className="flex items-center justify-between gap-2 text-xs bg-white/[0.04] rounded-lg px-3 py-1.5"
                            >
                              <span className="text-slate-200">
                                <b className="text-cyan-300 mr-1.5">{toBn(ev.minute)}&apos;</b>
                                <span className="mr-1.5">{icon}</span>· {t?.short} ·{' '}
                                {ev.type === 'sub'
                                  ? `আউট: #${p?.jerseyNo ?? ''} ${p?.name ?? ''} → ইন: #${pIn?.jerseyNo ?? ''} ${pIn?.name ?? ''}`
                                  : `#${p?.jerseyNo ?? ''} ${p?.name ?? ''}`}
                                {pAssist ? (
                                  <span className="text-emerald-300 ml-1">
                                    (অ্যাসিস্ট: #{pAssist.jerseyNo} {pAssist.name})
                                  </span>
                                ) : null}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[
                      { team: teamA, stats: statsA },
                      { team: teamB, stats: statsB },
                    ].map(({ team, stats }, i) => (
                      <div
                        key={team?.id ?? i}
                        className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 space-y-2"
                      >
                        <div className="text-xs font-bold text-white inline-flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-cyan-300" />
                          {team?.name ?? 'দল'}
                        </div>
                        {stats.length === 0 ? (
                          <div className="text-xs text-[#8d97c4]">খেলোয়াড় নেই।</div>
                        ) : (
                          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                            {stats.map((st) => (
                              <button
                                type="button"
                                key={st.player.id}
                                onClick={() =>
                                  team &&
                                  setSelectedPlayer({ teamId: team.id, playerId: st.player.id })
                                }
                                className="w-full flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] px-2.5 py-1.5 text-xs text-left cursor-pointer transition-colors"
                              >
                                <span className="truncate text-slate-100">
                                  <b className="text-cyan-300 mr-1">
                                    #{toBn(st.player.jerseyNo)}
                                  </b>
                                  {st.player.name}
                                </span>
                                <span className="shrink-0 text-[11px] text-[#8d97c4] tabular-nums">
                                  {st.goals > 0 ? `⚽${toBn(st.goals)} ` : ''}
                                  {st.yellowCards > 0 ? '🟨 ' : ''}
                                  {st.redCards > 0 ? '🟥 ' : ''}
                                  {st.minutesPlayed > 0 ? `${toBn(st.minutesPlayed)}'` : 'বেঞ্চ'}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Player Tournament History Modal */}
      {selectedPlayer !== null && (() => {
        const hist = getPlayerTournamentHistory(
          state,
          selectedPlayer.teamId,
          selectedPlayer.playerId,
          nowMs
        );
        if (!hist) return null;
        return (
          <div
            onClick={() => setSelectedPlayer(null)}
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#040714]/85 backdrop-blur-md"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/15 bg-[#0b1128] p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className="w-14 h-14 rounded-2xl grid place-items-center text-xl font-extrabold text-white border-2 border-white/80 shrink-0 shadow-lg"
                    style={{
                      background: `linear-gradient(135deg, hsl(${hist.team.hue} 80% 52%), hsl(${hist.team.hue + 35} 75% 36%))`,
                    }}
                  >
                    #{toBn(hist.player.jerseyNo)}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-bold text-[#ffcf4a]">
                        {hist.player.position ?? 'CM'}
                      </span>
                      <span className="text-xs text-[#8d97c4] truncate">{hist.team.name}</span>
                    </div>
                    <h3 className="font-bangla-display text-xl font-bold text-white truncate">
                      {hist.player.name}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPlayer(null)}
                  className="p-2 rounded-xl bg-white/[0.06] text-white hover:bg-white/10 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Career Summary Stats */}
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 text-center">
                {[
                  { label: 'ম্যাচ', val: toBn(hist.matchesPlayed), color: 'text-white' },
                  { label: 'মিনিট', val: `${toBn(hist.totalMinutes)}'`, color: 'text-cyan-300' },
                  { label: 'গোল', val: toBn(hist.totalGoals), color: 'text-[#ffcf4a]' },
                  { label: 'অ্যাসিস্ট', val: toBn(hist.totalAssists), color: 'text-emerald-300' },
                  { label: 'MOTM', val: toBn(hist.motmCount), color: 'text-amber-200' },
                  { label: 'হলুদ', val: toBn(hist.totalYellow), color: 'text-amber-300' },
                  { label: 'লাল', val: toBn(hist.totalRed), color: 'text-rose-400' },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-xl bg-white/[0.05] border border-white/10 py-2.5 px-1"
                  >
                    <div className={`text-base sm:text-lg font-extrabold tabular-nums ${s.color}`}>
                      {s.val}
                    </div>
                    <div className="text-[10px] text-[#8d97c4]">{s.label}</div>
                  </div>
                ))}
              </div>

              {/* Match-by-Match Breakdown */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#ffcf4a]">ম্যাচভিত্তিক ইতিহাস</div>
                {hist.matchHistory.length === 0 ? (
                  <div className="text-xs text-[#8d97c4] py-4 text-center rounded-xl border border-dashed border-white/10">
                    এই খেলোয়াড় এখনো কোনো ম্যাচ খেলেনি।
                  </div>
                ) : (
                  <div className="space-y-2">
                    {hist.matchHistory.map((m) => (
                      <div
                        key={m.matchNo}
                        className="rounded-xl bg-white/[0.04] border border-white/10 p-3 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">
                            ম্যাচ {toBn(m.matchNo)} ({m.roundLabel}) · বনাম {m.opponentName}
                          </span>
                          <span className="text-[#ffcf4a] font-bold tabular-nums shrink-0">
                            {m.scoreText}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8d97c4]">
                          <span>
                            {m.statusLabel}
                            {m.minutesPlayed > 0 ? ` · ${toBn(m.minutesPlayed)}' খেলেছে` : ''}
                          </span>
                          <span className="flex items-center gap-2">
                            {m.isMotm && (
                              <span className="text-amber-200 font-semibold">⭐ MOTM</span>
                            )}
                            {m.goalMinutes.length > 0 && (
                              <span className="text-[#ffcf4a]">
                                ⚽ {m.goalMinutes.map((g) => `${toBn(g)}'`).join(', ')}
                              </span>
                            )}
                            {m.assistMinutes.length > 0 && (
                              <span className="text-emerald-300">
                                🎯 {m.assistMinutes.map((a) => `${toBn(a)}'`).join(', ')}
                              </span>
                            )}
                            {m.yellowMinutes.length > 0 && (
                              <span className="text-amber-300">
                                🟨 {m.yellowMinutes.map((y) => `${toBn(y)}'`).join(', ')}
                              </span>
                            )}
                            {m.redMinutes.length > 0 && (
                              <span className="text-rose-300">
                                🟥 {m.redMinutes.map((r) => `${toBn(r)}'`).join(', ')}
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <footer className="hidden sm:block mt-8 border-t border-white/10 bg-[#060913]/90 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#8d97c4]">
          <div className="font-bangla-display text-sm font-bold text-white">{state.title}</div>
          <div>আয়োজক: {state.ownerName}</div>
        </div>
      </footer>

      {/* Mobile Android-Style Bottom Navigation Bar */}
      <nav
        aria-label="টুর্নামেন্ট মোবাইল নেভিগেশন"
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-[#080d18]/95 backdrop-blur-xl border-t border-white/12 pb-[env(safe-area-inset-bottom,0px)]"
      >
        <div
          className={`grid h-14 ${
            state.format === 'group_knockout' && state.groupConfig ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          <button
            type="button"
            onClick={() => setViewMode('bracket')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold active:scale-95 transition-transform cursor-pointer ${
              viewMode === 'bracket'
                ? 'text-[#a3e635] border-t-2 border-[#a3e635]'
                : 'text-slate-300'
            }`}
          >
            <GitBranch className="w-4 h-4" />
            ব্র্যাকেট
          </button>
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold active:scale-95 transition-transform cursor-pointer ${
              viewMode === 'cards'
                ? 'text-[#a3e635] border-t-2 border-[#a3e635]'
                : 'text-slate-300'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            ম্যাচসমূহ
          </button>
          {state.format === 'group_knockout' && state.groupConfig && (
            <button
              type="button"
              onClick={() => setViewMode('standings')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold active:scale-95 transition-transform cursor-pointer ${
                viewMode === 'standings'
                  ? 'text-[#a3e635] border-t-2 border-[#a3e635]'
                  : 'text-slate-300'
              }`}
            >
              <Table2 className="w-4 h-4" />
              টেবিল
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-300 active:scale-95 transition-transform cursor-pointer"
          >
            <Home className="w-4 h-4" />
            হোম
          </button>
        </div>
      </nav>

      {showQrModal && (
        <TournamentQrModal
          slug={state.slug}
          title={state.title}
          venue={state.venue}
          url={getPublicTournamentUrl(state.slug)}
          onClose={() => setShowQrModal(false)}
        />
      )}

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
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                {CONFETTI_PIECES.map((c) => (
                  <motion.span
                    key={c.id}
                    initial={{ y: -20, opacity: 1, rotate: 0 }}
                    animate={{ y: 420, opacity: 0, rotate: c.rotate }}
                    transition={{ duration: c.duration, delay: c.delay, ease: 'easeOut' }}
                    style={{ left: c.left, backgroundColor: c.color }}
                    className="absolute top-0 w-2.5 h-3.5 rounded-sm"
                  />
                ))}
              </div>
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
