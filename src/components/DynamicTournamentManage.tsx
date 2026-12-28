import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Menu,
  Pause,
  Pencil,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Trash2,
  Trophy,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  DynamicMatchDef,
  DynamicMatchSource,
  DynamicTournamentState,
  PlayerPosition,
  TeamInfo,
} from '../types/tournament.ts';
import { getTeamLogoSrc, isValidScore, toBn } from '../utils/bracket.ts';
import {
  getDynamicWinnerIndex,
  getMatchElapsedClock,
  getMatchElapsedMinutes,
  getTournamentTopScorers,
  resolveDynamicMatchTeams,
} from '../utils/dynamicBracket.ts';
import { describeGroupRankSource } from '../utils/groupKnockout.ts';
import { getPublicTournamentUrl } from '../utils/nativeApp.ts';
import TournamentQrModal from './TournamentQrModal.tsx';
import { getStoredUserToken } from './UserPortal.tsx';

type ManageTab = 'matches' | 'teams' | 'media';

function parseScoreInput(raw: string): number | null {
  const normalized = raw
    .trim()
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  if (normalized === '') return null;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(99, Math.floor(n)));
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

async function readResizedLogoDataUrl(file: File): Promise<string> {
  const raw = await readFileAsDataUrl(file);
  if (file.type === 'image/gif') return raw;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 256;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(raw);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
}

function encodeDynSource(src: DynamicMatchSource): string {
  if (src.type === 'team') return `team:${src.teamId}`;
  if (src.type === 'group_rank') return `group:${src.groupId}:${src.rank}`;
  return `winner:${src.matchNo}`;
}

function decodeDynSource(val: string): DynamicMatchSource {
  if (val.startsWith('winner:')) return { type: 'winner', matchNo: Number(val.slice(7)) };
  if (val.startsWith('group:')) {
    const [, groupId, rank] = val.split(':');
    return { type: 'group_rank', groupId, rank: Number(rank) || 1 };
  }
  return { type: 'team', teamId: val.slice(5) };
}

function DynamicMatchAdminCard({
  def,
  state,
  onSave,
  onSaveMatchup,
  onSaveInfo,
  onDeleteMatch,
  onStartMatch,
  onTogglePauseMatch,
  onSetPeriod,
  onAddEvent,
  onRemoveEvent,
  onSaveLineup,
  onSetMotm,
}: {
  def: DynamicMatchDef;
  state: DynamicTournamentState;
  onSave: (
    no: number,
    payload:
      | { sa: number; sb: number; pa: number | null; pb: number | null; done: boolean; w: 0 | 1 | null }
      | { reset: true }
  ) => Promise<void>;
  onSaveMatchup: (
    no: number,
    sourceA: DynamicMatchSource,
    sourceB: DynamicMatchSource
  ) => Promise<void>;
  onSaveInfo: (
    no: number,
    info: { date: string; time: string; venue: string }
  ) => Promise<void>;
  onDeleteMatch: (no: number) => Promise<void>;
  onStartMatch: (no: number) => Promise<void>;
  onTogglePauseMatch: (no: number, paused: boolean) => Promise<void>;
  onSetPeriod: (
    no: number,
    period: '1H' | 'HT' | '2H' | 'FT' | 'ET1' | 'ET_HT' | 'ET2' | 'PEN'
  ) => Promise<void>;
  onAddEvent: (
    no: number,
    ev: {
      type: 'goal' | 'yellow' | 'red' | 'sub';
      teamId: string;
      minute: number;
      playerId: string;
      inPlayerId?: string;
      assistPlayerId?: string;
    }
  ) => Promise<void>;
  onRemoveEvent: (no: number, eventId: string) => Promise<void>;
  onSaveLineup: (
    no: number,
    lineup: { lineupA?: string[]; lineupB?: string[] }
  ) => Promise<void>;
  onSetMotm: (
    no: number,
    motm: { teamId: string; playerId: string } | null
  ) => Promise<void>;
}) {
  const [teamAId, teamBId] = resolveDynamicMatchTeams(
    def.matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
  const teamA = teamAId ? state.teams[teamAId] : null;
  const teamB = teamBId ? state.teams[teamBId] : null;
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

  const [scoreA, setScoreA] = useState<string>(isValidScore(rec?.sa) ? String(rec.sa) : '');
  const [scoreB, setScoreB] = useState<string>(isValidScore(rec?.sb) ? String(rec.sb) : '');
  const [penA, setPenA] = useState<string>(isValidScore(rec?.pa) ? String(rec.pa) : '');
  const [penB, setPenB] = useState<string>(isValidScore(rec?.pb) ? String(rec.pb) : '');
  const [busy, setBusy] = useState(false);
  const [editingMatchup, setEditingMatchup] = useState(false);
  const [srcA, setSrcA] = useState<string>(() => encodeDynSource(def.sourceA));
  const [srcB, setSrcB] = useState<string>(() => encodeDynSource(def.sourceB));
  const [editingInfo, setEditingInfo] = useState(false);
  const [dateDraft, setDateDraft] = useState(def.date ?? '');
  const [timeDraft, setTimeDraft] = useState(def.time ?? '');
  const [venueDraft, setVenueDraft] = useState(def.venue ?? '');
  const [showEvents, setShowEvents] = useState(false);
  const [showPenalty, setShowPenalty] = useState(false);
  const [evTab, setEvTab] = useState<'goal' | 'card' | 'sub' | 'lineup'>('goal');
  const [evTeamId, setEvTeamId] = useState<string>(teamAId ?? '');
  const [evPlayerId, setEvPlayerId] = useState<string>('');
  const [evInPlayerId, setEvInPlayerId] = useState<string>('');
  const [evCardType, setEvCardType] = useState<'yellow' | 'red'>('yellow');
  const [evMinute, setEvMinute] = useState<string>('1');
  const [evAssistPlayerId, setEvAssistPlayerId] = useState<string>('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!rec?.startedAt || done) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [rec?.startedAt, done]);

  const elapsedMinute = getMatchElapsedMinutes(rec, nowMs);
  const elapsedClock = getMatchElapsedClock(
    rec,
    nowMs,
    state.halfMinutes ?? 45,
    state.etHalfMinutes ?? 15
  );
  const fullEtMinutes = (state.halfMinutes ?? 45) * 2 + (state.etHalfMinutes ?? 15) * 2;
  const isEt2TimeEnded = !done && rec?.period === 'ET2' && elapsedMinute > fullEtMinutes;

  useEffect(() => {
    if (teamAId && (!evTeamId || (evTeamId !== teamAId && evTeamId !== teamBId))) {
      setEvTeamId(teamAId);
    }
  }, [teamAId, teamBId, evTeamId]);

  useEffect(() => {
    if (elapsedMinute > 0) setEvMinute(String(elapsedMinute));
  }, [elapsedMinute]);

  useEffect(() => {
    setSrcA(encodeDynSource(def.sourceA));
    setSrcB(encodeDynSource(def.sourceB));
    setDateDraft(def.date ?? '');
    setTimeDraft(def.time ?? '');
    setVenueDraft(def.venue ?? '');
  }, [def.sourceA, def.sourceB, def.date, def.time, def.venue]);

  useEffect(() => {
    setScoreA(isValidScore(rec?.sa) ? String(rec.sa) : '');
    setScoreB(isValidScore(rec?.sb) ? String(rec.sb) : '');
    setPenA(isValidScore(rec?.pa) ? String(rec.pa) : '');
    setPenB(isValidScore(rec?.pb) ? String(rec.pb) : '');
  }, [rec?.sa, rec?.sb, rec?.pa, rec?.pb, rec?.w, rec?.done]);

  const rawA = parseScoreInput(scoreA);
  const rawB = parseScoreInput(scoreB);
  const hasAnyScore = rawA !== null || rawB !== null;
  const parsedA = hasAnyScore ? (rawA ?? 0) : null;
  const parsedB = hasAnyScore ? (rawB ?? 0) : null;

  const rawPenA = parseScoreInput(penA);
  const rawPenB = parseScoreInput(penB);
  const hasAnyPen = rawPenA !== null || rawPenB !== null;
  const parsedPenA = hasAnyPen ? (rawPenA ?? 0) : null;
  const parsedPenB = hasAnyPen ? (rawPenB ?? 0) : null;

  const validNums = parsedA !== null && parsedB !== null;
  const validPenNums = parsedPenA !== null && parsedPenB !== null;
  const isDraw = validNums && parsedA === parsedB;
  const penWinnerIdx: 0 | 1 | null =
    isDraw && validPenNums && parsedPenA !== parsedPenB ? (parsedPenA > parsedPenB ? 0 : 1) : null;
  const canFinalize = validNums && (!isDraw || isGroupMatch || penWinnerIdx !== null);

  const handleAction = async (mode: 'live' | 'final' | 'reopen' | 'reset') => {
    setBusy(true);
    try {
      if (mode === 'reset') {
        await onSave(def.matchNo, { reset: true });
      } else if (mode === 'reopen' && rec) {
        await onSave(def.matchNo, {
          sa: rec.sa ?? 0,
          sb: rec.sb ?? 0,
          pa: rec.pa ?? null,
          pb: rec.pb ?? null,
          done: false,
          w: rec.w,
        });
      } else if (validNums) {
        await onSave(def.matchNo, {
          sa: parsedA,
          sb: parsedB,
          pa: isDraw ? parsedPenA : null,
          pb: isDraw ? parsedPenB : null,
          done: mode === 'final',
          w: isDraw ? penWinnerIdx : null,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-3 sm:p-5 space-y-3 sm:space-y-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5 text-xs sm:text-sm">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="font-bangla-display font-bold text-[#ffcf4a] tabular-nums">
            ম্যাচ {toBn(def.matchNo)}
          </span>
          <span className="text-white/30">·</span>
          <span className="text-[#8d97c4] truncate">{def.roundLabel}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs font-semibold">
          <button
            type="button"
            onClick={() => setEditingInfo((v) => !v)}
            className="px-2 sm:px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.05] text-[#8d97c4] hover:text-white cursor-pointer"
          >
            {editingInfo ? 'বন্ধ' : 'সময় ও ভেন্যু'}
          </button>
          <button
            type="button"
            onClick={() => setEditingMatchup((v) => !v)}
            className="px-2 sm:px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.05] text-[#8d97c4] hover:text-white cursor-pointer"
          >
            {editingMatchup ? 'বন্ধ' : 'দল বদলান'}
          </button>
          {!done && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onDeleteMatch(def.matchNo);
                } finally {
                  setBusy(false);
                }
              }}
              title="ম্যাচ ডিলিট করুন"
              className="p-1.5 rounded-lg border border-rose-400/20 text-rose-300 hover:bg-rose-500/10 cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {done && <span className="text-[#b6ff3b]">সম্পন্ন</span>}
          {isLive && <span className="text-[#22d3ee]">লাইভ চলছে</span>}
          {!done && !isLive && <span className="text-[#8d97c4]">অপেক্ষমান</span>}
        </div>
      </div>

      {editingInfo && (
        <div className="rounded-xl bg-white/[0.04] border border-amber-400/25 p-3 space-y-2.5">
          <div className="text-xs font-semibold text-[#ffcf4a]">
            ম্যাচের তারিখ, সময় ও ভেন্যু দিন
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-[#8d97c4] mb-1">তারিখ</label>
              <input
                type="date"
                value={/^\d{4}-\d{2}-\d{2}$/.test(dateDraft) ? dateDraft : ''}
                onChange={(e) => setDateDraft(e.target.value)}
                className="w-full min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white [color-scheme:dark]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8d97c4] mb-1">সময়</label>
              <input
                type="time"
                value={/^\d{2}:\d{2}$/.test(timeDraft) ? timeDraft : ''}
                onChange={(e) => setTimeDraft(e.target.value)}
                className="w-full min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white [color-scheme:dark]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8d97c4] mb-1">ভেন্যু / মাঠ</label>
              <select
                value={venueDraft}
                onChange={(e) => setVenueDraft(e.target.value)}
                className="w-full min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
              >
                <option value="">ভেন্যু নির্বাচন করুন</option>
                {Array.from(
                  new Set([
                    ...(state.venues && state.venues.length > 0 ? state.venues : [state.venue]),
                    ...(venueDraft ? [venueDraft] : []),
                  ].filter(Boolean))
                ).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSaveInfo(def.matchNo, {
                  date: dateDraft,
                  time: timeDraft,
                  venue: venueDraft,
                });
                setEditingInfo(false);
              } finally {
                setBusy(false);
              }
            }}
            className="min-h-[36px] px-3.5 rounded-lg text-xs font-semibold bg-[#ffcf4a] text-slate-950 disabled:opacity-40 cursor-pointer"
          >
            সময় ও ভেন্যু সেভ
          </button>
        </div>
      )}

      {editingMatchup && (
        <div className="rounded-xl bg-white/[0.04] border border-cyan-400/25 p-3 space-y-2.5">
          <div className="text-xs font-semibold text-cyan-300">
            কোন দলের সাথে কোন দলের খেলা নির্বাচন করুন
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={srcA}
              onChange={(e) => setSrcA(e.target.value)}
              className="min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
            >
              {Object.values(state.teams).map((t) => (
                <option key={t.id} value={`team:${t.id}`}>
                  {t.name}
                </option>
              ))}
              {state.bracket
                .filter((b) => b.matchNo !== def.matchNo)
                .map((b) => (
                  <option key={b.matchNo} value={`winner:${b.matchNo}`}>
                    বিজয়ী, ম্যাচ {toBn(b.matchNo)}
                  </option>
                ))}
            </select>
            <select
              value={srcB}
              onChange={(e) => setSrcB(e.target.value)}
              className="min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
            >
              {Object.values(state.teams).map((t) => (
                <option key={t.id} value={`team:${t.id}`}>
                  {t.name}
                </option>
              ))}
              {state.bracket
                .filter((b) => b.matchNo !== def.matchNo)
                .map((b) => (
                  <option key={b.matchNo} value={`winner:${b.matchNo}`}>
                    বিজয়ী, ম্যাচ {toBn(b.matchNo)}
                  </option>
                ))}
            </select>
          </div>
          <button
            type="button"
            disabled={busy || srcA === srcB}
            onClick={async () => {
              setBusy(true);
              try {
                await onSaveMatchup(def.matchNo, decodeDynSource(srcA), decodeDynSource(srcB));
                setEditingMatchup(false);
              } finally {
                setBusy(false);
              }
            }}
            className="min-h-[36px] px-3.5 rounded-lg text-xs font-semibold bg-cyan-400 text-slate-950 disabled:opacity-40 cursor-pointer"
          >
            ম্যাচআপ সেভ করুন
          </button>
        </div>
      )}

      {!teamA || !teamB ? (
        <div className="rounded-xl bg-white/[0.03] border border-dashed border-white/15 p-3.5 text-sm text-[#8d97c4] space-y-1">
          <div>
            দল ১:{' '}
            {teamA
              ? teamA.name
              : def.sourceA.type === 'winner'
                ? `বিজয়ী, ম্যাচ ${toBn(def.sourceA.matchNo)}`
                : def.sourceA.type === 'group_rank'
                  ? describeGroupRankSource(def.sourceA.groupId, def.sourceA.rank, state.groupConfig)
                  : 'অনির্ধারিত'}
          </div>
          <div>
            দল ২:{' '}
            {teamB
              ? teamB.name
              : def.sourceB.type === 'winner'
                ? `বিজয়ী, ম্যাচ ${toBn(def.sourceB.matchNo)}`
                : def.sourceB.type === 'group_rank'
                  ? describeGroupRankSource(def.sourceB.groupId, def.sourceB.rank, state.groupConfig)
                  : 'অনির্ধারিত'}
          </div>
          <p className="pt-1 text-xs text-white/50">
            আগের রাউন্ডের ম্যাচ ফাইনাল হলেই এখানে স্কোর আপডেট করা যাবে।
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {[
            { team: teamA, val: scoreA, setVal: setScoreA, idx: 0 as const },
            { team: teamB, val: scoreB, setVal: setScoreB, idx: 1 as const },
          ].map(({ team, val, setVal, idx }) => (
            <div key={team.id} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {team.logo ? (
                  <img
                    src={getTeamLogoSrc(team.logo)}
                    alt={team.name}
                    className="w-8 h-8 rounded-full bg-white object-contain p-0.5 shrink-0"
                  />
                ) : (
                  <span
                    className="w-8 h-8 rounded-full grid place-items-center text-xs font-bold text-white shrink-0"
                    style={{
                      background: `linear-gradient(135deg, hsl(${team.hue} 85% 62%), hsl(${team.hue + 40} 80% 42%))`,
                    }}
                  >
                    {team.short}
                  </span>
                )}
                <span
                  className={`text-sm font-medium truncate ${
                    done && winnerIdx === idx ? 'text-[#b6ff3b] font-semibold' : 'text-[#f3f5ff]'
                  }`}
                >
                  {team.name}
                </span>
              </div>
              <input
                type="text"
                inputMode="numeric"
                value={val}
                onChange={(e) => setVal(e.target.value)}
                placeholder="০"
                className="w-20 min-h-[44px] rounded-xl bg-white/[0.07] border border-white/15 text-center text-lg font-bold text-white tabular-nums focus:outline-none focus:border-cyan-400"
              />
            </div>
          ))}

          {!isGroupMatch && isDraw && !showPenalty && !hasAnyPen && !done && (
            <button
              type="button"
              onClick={() => setShowPenalty(true)}
              className="text-xs text-amber-300/90 hover:text-amber-200 underline cursor-pointer"
            >
              + ম্যাচ সমতায় শেষ হলে পেনাল্টি / টাইব্রেকার স্কোর দিন
            </button>
          )}

          {!isGroupMatch && isDraw && (showPenalty || hasAnyPen || rec?.period === 'PEN' || isEt2TimeEnded) && (
            <div className="bg-amber-500/10 border border-amber-400/25 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-200">
                  {isEt2TimeEnded || rec?.period === 'PEN'
                    ? 'মোট সময় শেষ — এখন পেনাল্টি / টাইব্রেকার স্কোর দিন'
                    : 'স্কোর সমান — টাইব্রেকার / পেনাল্টি স্কোর দিন'}
                </span>
                {!hasAnyPen && (
                  <button
                    type="button"
                    onClick={() => setShowPenalty(false)}
                    className="text-[11px] text-[#8d97c4] hover:text-white cursor-pointer"
                  >
                    বন্ধ
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={penA}
                  onChange={(e) => setPenA(e.target.value)}
                  placeholder={`${teamA.short} পেনাল্টি`}
                  className="min-h-[40px] rounded-lg bg-white/[0.08] border border-white/15 text-center text-sm font-bold text-white"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={penB}
                  onChange={(e) => setPenB(e.target.value)}
                  placeholder={`${teamB.short} পেনাল্টি`}
                  className="min-h-[40px] rounded-lg bg-white/[0.08] border border-white/15 text-center text-sm font-bold text-white"
                />
              </div>
            </div>
          )}

          {/* Match Clock & Period Control Strip */}
          <div className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {!rec?.startedAt && !rec?.elapsedSeconds && !done ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onStartMatch(def.matchNo);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="min-h-[36px] px-3.5 rounded-lg text-xs font-semibold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  খেলা শুরু
                </button>
              ) : (
                <>
                  <span className="min-h-[36px] px-3 rounded-lg text-xs font-bold bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 inline-flex items-center gap-1.5 tabular-nums">
                    <Clock className="w-3.5 h-3.5" />
                    {elapsedClock}
                  </span>
                  {!done &&
                    rec?.period !== 'HT' &&
                    rec?.period !== 'FT' &&
                    rec?.period !== 'ET_HT' &&
                    rec?.period !== 'PEN' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onTogglePauseMatch(def.matchNo, !rec?.paused);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center gap-1.5 ${
                        rec?.paused
                          ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                          : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                      }`}
                    >
                      {rec?.paused ? (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          চালু
                        </>
                      ) : (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          থামান
                        </>
                      )}
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!done && (rec?.startedAt || (rec?.elapsedSeconds ?? 0) > 0) && (!rec?.period || rec.period === '1H') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetPeriod(def.matchNo, 'HT')}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-purple-400/35 bg-purple-500/15 text-purple-200 cursor-pointer"
                >
                  হাফটাইম
                </button>
              )}
              {!done && rec?.period === 'HT' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetPeriod(def.matchNo, '2H')}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-cyan-400/40 bg-cyan-500/20 text-cyan-200 cursor-pointer"
                >
                  ২য় অর্ধ শুরু ({toBn(state.halfMinutes ?? 45)}&apos;)
                </button>
              )}
              {!done && rec?.period === '2H' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetPeriod(def.matchNo, 'FT')}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-emerald-400/40 bg-emerald-500/20 text-emerald-200 cursor-pointer"
                >
                  ম্যাচ শেষ করুন ({toBn((state.halfMinutes ?? 45) * 2)}&apos;)
                </button>
              )}
              {!done && (rec?.period === '2H' || rec?.period === 'FT') && isDraw && !isGroupMatch && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSetPeriod(def.matchNo, 'ET1')}
                    className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-indigo-400/40 bg-indigo-500/20 text-indigo-200 cursor-pointer"
                  >
                    এক্সট্রা টাইম (ET)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setShowPenalty(true);
                      void onSetPeriod(def.matchNo, 'PEN');
                    }}
                    className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-amber-400/40 bg-amber-500/20 text-amber-200 cursor-pointer"
                  >
                    সরাসরি পেনাল্টি
                  </button>
                </>
              )}
              {!done && rec?.period === 'ET1' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetPeriod(def.matchNo, 'ET_HT')}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-purple-400/35 bg-purple-500/15 text-purple-200 cursor-pointer"
                >
                  ET হাফটাইম
                </button>
              )}
              {!done && rec?.period === 'ET_HT' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetPeriod(def.matchNo, 'ET2')}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-cyan-400/40 bg-cyan-500/20 text-cyan-200 cursor-pointer"
                >
                  ET ২য় অর্ধ ({toBn((state.halfMinutes ?? 45) * 2 + (state.etHalfMinutes ?? 15))}&apos;)
                </button>
              )}
              {!done && rec?.period === 'ET2' && isDraw && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowPenalty(true);
                    void onSetPeriod(def.matchNo, 'PEN');
                  }}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-amber-400/40 bg-amber-500/20 text-amber-200 cursor-pointer"
                >
                  পেনাল্টি শুটআউট
                </button>
              )}
            </div>
          </div>

          {/* Primary Match Actions */}
          <div className="flex flex-wrap gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setShowEvents((v) => !v)}
              className="min-h-[36px] sm:min-h-[42px] px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-semibold border border-amber-400/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
            >
              {showEvents ? 'ইভেন্ট বন্ধ' : 'গোল / কার্ড / সাব'}
            </button>
            <button
              type="button"
              disabled={busy || !validNums}
              onClick={() => handleAction('live')}
              className="min-h-[36px] sm:min-h-[42px] flex-1 sm:flex-none px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-sm font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white disabled:opacity-40 cursor-pointer"
            >
              লাইভ স্কোর সেভ
            </button>
            <button
              type="button"
              disabled={busy || !canFinalize}
              onClick={() => handleAction('final')}
              className="min-h-[36px] sm:min-h-[42px] flex-1 sm:flex-none px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-sm font-semibold bg-[#b6ff3b] text-[#0a1200] disabled:opacity-40 cursor-pointer"
            >
              ফাইনাল করুন
            </button>
            {done && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction('reopen')}
                className="min-h-[36px] sm:min-h-[42px] px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-medium border border-white/15 bg-white/[0.06] text-white cursor-pointer"
              >
                আবার খুলুন
              </button>
            )}
            {(hasScore || done) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmReset((v) => !v)}
                className="min-h-[36px] sm:min-h-[42px] px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs text-rose-300 border border-rose-400/20 hover:bg-rose-500/10 cursor-pointer inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                রিসেট
              </button>
            )}
          </div>

          {confirmReset && (hasScore || done) && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-rose-200">
                ম্যাচ {toBn(def.matchNo)}-এর স্কোর ও সময় রিসেট করতে চান?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setConfirmReset(false);
                    await handleAction('reset');
                  }}
                  className="min-h-[32px] px-3 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600 cursor-pointer disabled:opacity-40"
                >
                  হ্যাঁ, রিসেট করুন
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[32px] px-2.5 rounded-lg text-xs border border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/10 cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            </div>
          )}

          {showEvents && (
            <div className="rounded-2xl bg-white/[0.04] border border-white/15 p-3.5 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['goal', '⚽ গোল'],
                    ['card', '🟨🟥 কার্ড'],
                    ['sub', '🔄 সাব'],
                    ['lineup', '📋 একাদশ'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setEvTab(k)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      evTab === k
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-white/[0.06] text-[#8d97c4] hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {evTab !== 'lineup' ? (
                (() => {
                  const activeTeam = evTeamId === teamB.id ? teamB : teamA;
                  const players = activeTeam.players ?? [];
                  return (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={activeTeam.id}
                          onChange={(e) => {
                            setEvTeamId(e.target.value);
                            setEvPlayerId('');
                            setEvInPlayerId('');
                            setEvAssistPlayerId('');
                          }}
                          className="min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
                        >
                          <option value={teamA.id}>{teamA.name}</option>
                          <option value={teamB.id}>{teamB.name}</option>
                        </select>

                        <input
                          type="number"
                          min={0}
                          max={150}
                          value={evMinute}
                          onChange={(e) => setEvMinute(e.target.value)}
                          placeholder="মিনিট"
                          className="min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
                        />

                        {evTab === 'card' && (
                          <select
                            value={evCardType}
                            onChange={(e) => setEvCardType(e.target.value as 'yellow' | 'red')}
                            className="min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
                          >
                            <option value="yellow">🟨 হলুদ কার্ড</option>
                            <option value="red">🟥 লাল কার্ড</option>
                          </select>
                        )}
                      </div>

                      {players.length === 0 ? (
                        <p className="text-xs text-amber-300">
                          প্রথমে &quot;দল ও লোগো&quot; ট্যাব থেকে এই দলের খেলোয়াড় যোগ করুন।
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={evPlayerId}
                            onChange={(e) => setEvPlayerId(e.target.value)}
                            className="min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
                          >
                            <option value="">
                              {evTab === 'sub' ? 'মাঠ থেকে নামবে (Out)' : 'খেলোয়াড় নির্বাচন করুন'}
                            </option>
                            {players.map((p) => (
                              <option key={p.id} value={p.id}>
                                #{p.jerseyNo} {p.name}
                              </option>
                            ))}
                          </select>

                          {evTab === 'goal' && (
                            <select
                              value={evAssistPlayerId}
                              onChange={(e) => setEvAssistPlayerId(e.target.value)}
                              className="min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
                            >
                              <option value="">অ্যাসিস্ট (ঐচ্ছিক)</option>
                              {players
                                .filter((p) => p.id !== evPlayerId)
                                .map((p) => (
                                  <option key={p.id} value={p.id}>
                                    #{p.jerseyNo} {p.name}
                                  </option>
                                ))}
                            </select>
                          )}

                          {evTab === 'sub' && (
                            <select
                              value={evInPlayerId}
                              onChange={(e) => setEvInPlayerId(e.target.value)}
                              className="min-h-[38px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
                            >
                              <option value="">মাঠে নামবে (In)</option>
                              {players
                                .filter((p) => p.id !== evPlayerId)
                                .map((p) => (
                                  <option key={p.id} value={p.id}>
                                    #{p.jerseyNo} {p.name}
                                  </option>
                                ))}
                            </select>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={
                          busy ||
                          !evPlayerId ||
                          (evTab === 'sub' && (!evInPlayerId || evInPlayerId === evPlayerId))
                        }
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await onAddEvent(def.matchNo, {
                              type: evTab === 'card' ? evCardType : evTab,
                              teamId: activeTeam.id,
                              minute: Math.max(0, Number(evMinute) || 1),
                              playerId: evPlayerId,
                              ...(evTab === 'sub' ? { inPlayerId: evInPlayerId } : {}),
                              ...(evTab === 'goal' && evAssistPlayerId
                                ? { assistPlayerId: evAssistPlayerId }
                                : {}),
                            });
                            setEvPlayerId('');
                            setEvInPlayerId('');
                            setEvAssistPlayerId('');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="min-h-[36px] px-4 rounded-lg text-xs font-semibold bg-[#b6ff3b] text-slate-950 disabled:opacity-40 cursor-pointer"
                      >
                        {evTab === 'goal'
                          ? '⚽ গোল যোগ করুন'
                          : evTab === 'sub'
                            ? '🔄 সাব সেভ করুন'
                            : 'কার্ড যোগ করুন'}
                      </button>
                    </div>
                  );
                })()
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {[
                    { team: teamA, side: 'A' as const, ids: rec?.lineupA ?? (teamA.players ?? []).slice(0, 11).map((p) => p.id) },
                    { team: teamB, side: 'B' as const, ids: rec?.lineupB ?? (teamB.players ?? []).slice(0, 11).map((p) => p.id) },
                  ].map(({ team, side, ids }) => (
                    <div key={team.id} className="space-y-1.5">
                      <div className="font-semibold text-white">{team.name} (শুরুর একাদশ)</div>
                      {(team.players ?? []).length === 0 ? (
                        <div className="text-[#8d97c4]">কোনো খেলোয়াড় নেই</div>
                      ) : (
                        <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                          {(team.players ?? []).map((p) => {
                            const checked = ids.includes(p.id);
                            return (
                              <label
                                key={p.id}
                                className="flex items-center gap-2 text-slate-200 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const next = checked
                                      ? ids.filter((x) => x !== p.id)
                                      : [...ids, p.id];
                                    void onSaveLineup(
                                      def.matchNo,
                                      side === 'A' ? { lineupA: next } : { lineupB: next }
                                    );
                                  }}
                                />
                                <span>
                                  #{p.jerseyNo} {p.name}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(rec?.events ?? []).length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#8d97c4]">ম্যাচ ইভেন্টসমূহ</div>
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
                        ? '⚽'
                        : ev.type === 'yellow'
                          ? '🟨'
                          : ev.type === 'red'
                            ? '🟥'
                            : '🔄';
                    return (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between gap-2 text-xs bg-white/[0.04] rounded-lg px-2.5 py-1.5"
                      >
                        <span className="truncate text-slate-200">
                          {icon} {toBn(ev.minute)}&apos; · {t?.short} ·{' '}
                          {ev.type === 'sub'
                            ? `আউট: #${p?.jerseyNo ?? ''} ${p?.name ?? ''} → ইন: #${pIn?.jerseyNo ?? ''} ${pIn?.name ?? ''}`
                            : `#${p?.jerseyNo ?? ''} ${p?.name ?? ''}`}
                          {pAssist ? ` (অ্যাসিস্ট: #${pAssist.jerseyNo} ${pAssist.name})` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRemoveEvent(def.matchNo, ev.id)}
                          className="text-rose-300 hover:text-rose-200 font-bold cursor-pointer shrink-0"
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Optional Man of the Match (MOTM) selector */}
              {((teamA.players ?? []).length > 0 || (teamB.players ?? []).length > 0) && (
                <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-[#ffcf4a] shrink-0">
                    ⭐ ম্যান অব দ্য ম্যাচ (ঐচ্ছিক):
                  </span>
                  <select
                    value={rec?.motm ? `${rec.motm.teamId}:${rec.motm.playerId}` : ''}
                    disabled={busy || !rec}
                    onChange={async (e) => {
                      const val = e.target.value;
                      setBusy(true);
                      try {
                        if (!val) {
                          await onSetMotm(def.matchNo, null);
                        } else {
                          const [tId, pId] = val.split(':');
                          await onSetMotm(def.matchNo, { teamId: tId, playerId: pId });
                        }
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="w-full sm:w-auto sm:flex-1 min-w-0 min-h-[36px] rounded-lg bg-[#0a0f25] border border-white/15 px-2.5 text-xs text-white"
                  >
                    <option value="">নির্বাচন করা হয়নি</option>
                    {[teamA, teamB].map((t) =>
                      (t.players ?? []).map((p) => (
                        <option key={`${t.id}:${p.id}`} value={`${t.id}:${p.id}`}>
                          [{t.short}] #{p.jerseyNo} {p.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DynamicTeamCard({
  team,
  goalCounts,
  onUpdate,
  onUploadLogo,
  onRemoveLogo,
  onAddPlayer,
  onUpdatePlayer,
  onRemovePlayer,
}: {
  team: TeamInfo;
  goalCounts: Record<string, number>;
  onUpdate: (id: string, patch: { name: string; short: string; hue: number }) => Promise<void>;
  onUploadLogo: (id: string, dataUrl: string) => Promise<void>;
  onRemoveLogo: (id: string) => Promise<void>;
  onAddPlayer: (
    id: string,
    player: { name: string; jerseyNo: number; position: PlayerPosition }
  ) => Promise<void>;
  onUpdatePlayer: (
    id: string,
    playerId: string,
    player: { name: string; jerseyNo: number; position: PlayerPosition }
  ) => Promise<void>;
  onRemovePlayer: (id: string, playerId: string) => Promise<void>;
}) {
  const [name, setName] = useState(team.name);
  const [short, setShort] = useState(team.short);
  const [saving, setSaving] = useState(false);
  const [showPlayers, setShowPlayers] = useState(false);
  const [playerName, setPlayerName] = useState('');
  const [jerseyNo, setJerseyNo] = useState('');
  const [position, setPosition] = useState<PlayerPosition>('CM');
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [editPlayerName, setEditPlayerName] = useState('');
  const [editJerseyNo, setEditJerseyNo] = useState('');
  const [editPosition, setEditPosition] = useState<PlayerPosition>('CM');
  const fileRef = useRef<HTMLInputElement>(null);
  const players = team.players ?? [];

  useEffect(() => {
    setName(team.name);
    setShort(team.short);
  }, [team.name, team.short]);

  const dirty = name !== team.name || short !== team.short;

  return (
    <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 space-y-3">
      <div className="flex items-center gap-3">
        {team.logo ? (
          <img
            src={getTeamLogoSrc(team.logo)}
            alt={team.name}
            className="w-11 h-11 rounded-full bg-white object-contain p-1 shrink-0"
          />
        ) : (
          <span
            className="w-11 h-11 rounded-full grid place-items-center text-sm font-bold text-white shrink-0"
            style={{
              background: `linear-gradient(135deg, hsl(${team.hue} 85% 62%), hsl(${team.hue + 40} 80% 42%))`,
            }}
          >
            {short || team.short}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white truncate">{team.name}</div>
          <div className="text-xs text-[#8d97c4]">আইডি: {team.id}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <input
          type="text"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          className="sm:col-span-3 min-h-[42px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
        />
        <input
          type="text"
          value={short}
          maxLength={4}
          onChange={(e) => setShort(e.target.value)}
          className="min-h-[42px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white text-center focus:outline-none focus:border-cyan-400"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setSaving(true);
              try {
                const dataUrl = await readResizedLogoDataUrl(f);
                await onUploadLogo(team.id, dataUrl);
              } finally {
                setSaving(false);
              }
            }}
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => fileRef.current?.click()}
            className="min-h-[38px] px-3 rounded-xl text-xs font-semibold border border-white/15 bg-white/[0.06] text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {team.logo ? 'লোগো বদলান' : 'লোগো আপলোড'}
          </button>
          {team.logo && (
            <button
              type="button"
              disabled={saving}
              onClick={() => onRemoveLogo(team.id)}
              className="min-h-[38px] px-3 rounded-xl text-xs text-rose-300 border border-rose-400/20 cursor-pointer"
            >
              সরান
            </button>
          )}
        </div>
        <button
          type="button"
          disabled={saving || !dirty}
          onClick={async () => {
            setSaving(true);
            try {
              await onUpdate(team.id, { name, short, hue: team.hue });
            } finally {
              setSaving(false);
            }
          }}
          className="min-h-[38px] px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          সেভ
        </button>
      </div>

      {/* Team Players (Max 20) */}
      <div className="pt-2 border-t border-white/10 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowPlayers((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-semibold text-[#ffcf4a] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <UserPlus className="w-3.5 h-3.5" />
            খেলোয়াড় ({toBn(players.length)}/২০)
          </span>
          <span className="text-[#8d97c4]">{showPlayers ? 'লুকান' : 'দেখুন / যোগ করুন'}</span>
        </button>

        {showPlayers && (
          <div className="space-y-2.5">
            {players.length < 20 && (
              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <input
                  type="text"
                  value={playerName}
                  maxLength={60}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="খেলোয়াড়ের নাম"
                  className="w-full sm:flex-1 min-w-0 min-h-[38px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={jerseyNo}
                  onChange={(e) => setJerseyNo(e.target.value)}
                  placeholder="জার্সি"
                  className="w-16 min-h-[38px] rounded-xl bg-white/[0.06] border border-white/15 px-2 text-xs text-center text-white"
                />
                <select
                  value={position}
                  onChange={(e) => setPosition(e.target.value as PlayerPosition)}
                  className="min-h-[38px] rounded-xl bg-[#0a0f25] border border-white/15 px-2 text-xs text-white"
                >
                  <optgroup label="গোলকিপার">
                    <option value="GK">GK</option>
                  </optgroup>
                  <optgroup label="ডিফেন্ডার (Defender)">
                    <option value="RB">RB</option>
                    <option value="CB">CB</option>
                    <option value="LB">LB</option>
                  </optgroup>
                  <optgroup label="মিডফিল্ডার (Midfielder)">
                    <option value="CDM">CDM</option>
                    <option value="CM">CM</option>
                    <option value="CAM">CAM</option>
                  </optgroup>
                  <optgroup label="অ্যাটাকার (Attacker)">
                    <option value="RW">RW</option>
                    <option value="ST">ST</option>
                    <option value="LW">LW</option>
                  </optgroup>
                </select>
                <button
                  type="button"
                  disabled={saving || !playerName.trim() || jerseyNo.trim() === ''}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await onAddPlayer(team.id, {
                        name: playerName.trim(),
                        jerseyNo: Number(jerseyNo),
                        position,
                      });
                      setPlayerName('');
                      setJerseyNo('');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="min-h-[38px] px-3 rounded-xl text-xs font-semibold bg-[#b6ff3b] text-slate-950 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  যোগ
                </button>
              </div>
            )}

            {players.length > 0 && (
              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                {players.map((p) => {
                  const g = goalCounts[`${team.id}:${p.id}`] ?? 0;
                  const isEditing = editingPlayerId === p.id;
                  if (isEditing) {
                    return (
                      <div
                        key={p.id}
                        className="rounded-lg bg-white/[0.06] border border-cyan-400/30 p-2 space-y-2"
                      >
                        <div className="flex flex-wrap sm:flex-nowrap gap-1.5">
                          <input
                            type="text"
                            value={editPlayerName}
                            maxLength={60}
                            onChange={(e) => setEditPlayerName(e.target.value)}
                            className="w-full sm:flex-1 min-w-0 min-h-[34px] rounded-lg bg-[#0a0f25] border border-white/15 px-2 text-xs text-white"
                          />
                          <input
                            type="number"
                            min={0}
                            max={99}
                            value={editJerseyNo}
                            onChange={(e) => setEditJerseyNo(e.target.value)}
                            className="w-16 min-h-[34px] rounded-lg bg-[#0a0f25] border border-white/15 px-2 text-xs text-center text-white"
                          />
                          <select
                            value={editPosition}
                            onChange={(e) => setEditPosition(e.target.value as PlayerPosition)}
                            className="min-h-[34px] rounded-lg bg-[#0a0f25] border border-white/15 px-2 text-xs text-white"
                          >
                            <optgroup label="গোলকিপার">
                              <option value="GK">GK</option>
                            </optgroup>
                            <optgroup label="ডিফেন্ডার (Defender)">
                              <option value="RB">RB</option>
                              <option value="CB">CB</option>
                              <option value="LB">LB</option>
                            </optgroup>
                            <optgroup label="মিডফিল্ডার (Midfielder)">
                              <option value="CDM">CDM</option>
                              <option value="CM">CM</option>
                              <option value="CAM">CAM</option>
                            </optgroup>
                            <optgroup label="অ্যাটাকার (Attacker)">
                              <option value="RW">RW</option>
                              <option value="ST">ST</option>
                              <option value="LW">LW</option>
                            </optgroup>
                          </select>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={saving || !editPlayerName.trim() || editJerseyNo.trim() === ''}
                            onClick={async () => {
                              setSaving(true);
                              try {
                                await onUpdatePlayer(team.id, p.id, {
                                  name: editPlayerName.trim(),
                                  jerseyNo: Number(editJerseyNo),
                                  position: editPosition,
                                });
                                setEditingPlayerId(null);
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className="min-h-[30px] px-3 rounded-lg text-xs font-semibold bg-cyan-400 text-slate-950 disabled:opacity-40 cursor-pointer"
                          >
                            সেভ
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPlayerId(null)}
                            className="min-h-[30px] px-3 rounded-lg text-xs text-[#8d97c4] hover:text-white cursor-pointer"
                          >
                            বাতিল
                          </button>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate text-slate-200">
                        <b className="text-cyan-300 mr-1.5">#{toBn(p.jerseyNo)}</b>
                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] text-[#ffcf4a] font-semibold mr-1.5">
                          {p.position ?? 'CM'}
                        </span>
                        {p.name}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {g > 0 && (
                          <span className="text-[11px] font-semibold text-[#ffcf4a]">
                            ⚽ {toBn(g)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlayerId(p.id);
                            setEditPlayerName(p.name);
                            setEditJerseyNo(String(p.jerseyNo));
                            setEditPosition((p.position as PlayerPosition) ?? 'CM');
                          }}
                          title="এডিট করুন"
                          className="text-cyan-300 hover:text-cyan-200 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemovePlayer(team.id, p.id)}
                          className="text-rose-300 hover:text-rose-200 font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function DynamicTournamentManage({
  slug,
  onNavigate,
}: {
  slug: string;
  onNavigate: (to: string) => void;
}) {
  const [token] = useState<string | null>(() => getStoredUserToken());
  const [state, setState] = useState<DynamicTournamentState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ManageTab>('matches');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [titleDraft, setTitleDraft] = useState('');
  const [subtitleDraft, setSubtitleDraft] = useState('');
  const [venueDraft, setVenueDraft] = useState('');
  const [venuesDraft, setVenuesDraft] = useState<string[]>([]);
  const [halfMinutesDraft, setHalfMinutesDraft] = useState<number>(45);
  const [etHalfMinutesDraft, setEtHalfMinutesDraft] = useState<number>(15);
  const [newVenueInput, setNewVenueInput] = useState('');

  const bannerRef = useRef<HTMLInputElement>(null);
  const trophyRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const [modEmail, setModEmail] = useState('');
  const [modBusy, setModBusy] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!token) {
      onNavigate('/login');
      return;
    }
    fetch(`/api/tournaments/${slug}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error('টুর্নামেন্ট পাওয়া যায়নি।');
        return (await r.json()) as DynamicTournamentState;
      })
      .then((data) => {
        setState(data);
        setTitleDraft(data.title);
        setSubtitleDraft(data.subtitle);
        setVenueDraft(data.venue);
        setHalfMinutesDraft(data.halfMinutes ?? 45);
        setEtHalfMinutesDraft(data.etHalfMinutes ?? 15);
        setVenuesDraft(
          data.venues && data.venues.length > 0
            ? data.venues
            : data.venue
              ? [data.venue]
              : []
        );
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'লোড করা যায়নি।');
      });
  }, [slug, token, onNavigate]);

  const apiCall = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.headers as Record<string, string> | undefined),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onNavigate('/login');
        throw new Error('অনুগ্রহ করে আবার লগইন করুন।');
      }
      if (!res.ok) {
        throw new Error(data.error || 'সার্ভারে সমস্যা হয়েছে।');
      }
      return data as DynamicTournamentState;
    },
    [token, onNavigate]
  );

  const sortedTeams = useMemo(
    () => (state ? Object.values(state.teams) : []),
    [state]
  );

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 text-center">
        <div className="space-y-3">
          <p className="text-sm text-rose-300">{error}</p>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="min-h-[40px] px-4 rounded-xl bg-white/10 text-xs text-white cursor-pointer"
          >
            ড্যাশবোর্ডে ফিরুন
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

  return (
    <div className="min-h-screen pb-16">
      <header className="sticky top-0 z-30 bg-[#060a1a]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="মেনু খুলুন"
              className="sm:hidden min-h-[34px] min-w-[34px] p-1.5 rounded-xl border border-white/15 bg-white/[0.06] text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-white/15 bg-white/[0.05] text-[11px] sm:text-xs font-medium text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              ড্যাশবোর্ড
            </button>
            <div className="min-w-0">
              <div className="font-bangla-display text-xs sm:text-base font-bold text-white truncate">
                {state.title}
              </div>
              <div className="text-[10px] sm:text-[11px] text-[#8d97c4]">{toBn(state.teamCount)} দল</div>
            </div>
          </div>

          <div className="hidden sm:flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="min-h-[38px] px-3.5 rounded-xl border border-[#a3e635]/35 bg-[#a3e635]/15 text-[#a3e635] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#a3e635]/25"
            >
              <QrCode className="w-3.5 h-3.5" />
              QR কোড
            </button>
            <button
              type="button"
              onClick={() => {
                const url = getPublicTournamentUrl(state.slug);
                navigator.clipboard?.writeText(url).catch(() => {});
                showToast('ok', 'পাবলিক লাইভ লিংক কপি হয়েছে');
              }}
              className="min-h-[38px] px-3.5 rounded-xl border border-white/15 bg-white/[0.06] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-white/10"
            >
              <Copy className="w-3.5 h-3.5 text-cyan-300" />
              লিংক কপি
            </button>
            <button
              type="button"
              onClick={() => onNavigate(`/t/${state.slug}`)}
              className="min-h-[38px] px-3.5 rounded-xl bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              লাইভ ভিউ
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
                  {(
                    [
                      ['matches', 'ম্যাচ ও স্কোর', Trophy],
                      ['teams', 'দল ও লোগো', Users],
                      ['media', 'তথ্য ও মিডিয়া', ImageIcon],
                    ] as const
                  ).map(([key, label, Icon]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setTab(key);
                        setMobileMenuOpen(false);
                      }}
                      className={`min-h-[42px] px-3.5 rounded-xl text-sm font-semibold flex items-center gap-2.5 text-left cursor-pointer ${
                        tab === key
                          ? 'bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white'
                          : 'bg-white/[0.04] border border-white/10 text-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {label}
                    </button>
                  ))}
                  <div className="h-px bg-white/10 my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setShowQrModal(true);
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[#a3e635]/15 border border-[#a3e635]/35 text-sm font-semibold text-[#a3e635] flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                    QR কোড ও ডাউনলোড
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = getPublicTournamentUrl(state.slug);
                      navigator.clipboard?.writeText(url).catch(() => {});
                      showToast('ok', 'পাবলিক লাইভ লিংক কপি হয়েছে');
                      setMobileMenuOpen(false);
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-medium text-white flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <Copy className="w-4 h-4 text-cyan-300" />
                    পাবলিক লিংক কপি
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate(`/t/${state.slug}`);
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-cyan-400 text-slate-950 text-sm font-semibold flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    পাবলিক লাইভ ভিউ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate('/dashboard');
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-medium text-slate-200 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4 text-[#ffcf4a]" />
                    ড্যাশবোর্ডে ফিরুন
                  </button>
                </nav>
              </div>
              <div className="text-[11px] text-[#8d97c4] border-t border-white/10 pt-3">
                {toBn(state.teamCount)} দলের টুর্নামেন্ট
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl border border-white/15 bg-[#0b1128] px-4 py-2.5 text-xs font-semibold text-white shadow-xl flex items-center gap-2">
          <CheckCircle2
            className={`w-4 h-4 ${toast.type === 'ok' ? 'text-[#b6ff3b]' : 'text-rose-400'}`}
          />
          {toast.text}
        </div>
      )}

      <main className="max-w-6xl mx-auto px-3 sm:px-4 pt-4 sm:pt-6 space-y-4 sm:space-y-6">
        <div className="grid grid-cols-3 sm:flex sm:flex-wrap gap-1.5 sm:gap-2">
          {(
            [
              ['matches', 'ম্যাচ ও স্কোর', Trophy],
              ['teams', 'দল ও লোগো', Users],
              ['media', 'তথ্য ও মিডিয়া', ImageIcon],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`min-h-[38px] sm:min-h-[42px] px-2 sm:px-4 rounded-xl text-[11px] sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer text-center ${
                tab === key
                  ? 'bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white'
                  : 'bg-white/[0.06] text-[#8d97c4] hover:text-white border border-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {tab === 'matches' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {state.bracket.map((def) => (
              <DynamicMatchAdminCard
                key={def.matchNo}
                def={def}
                state={state}
                onSave={async (no, payload) => {
                  try {
                    const updated = await apiCall(`/api/tournaments/${state.slug}/matches/${no}`, {
                      method: 'PUT',
                      body: JSON.stringify(payload),
                    });
                    setState(updated);
                    showToast('ok', `ম্যাচ ${toBn(no)} আপডেট হয়েছে`);
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'আপডেট হয়নি');
                  }
                }}
                onSaveMatchup={async (no, sourceA, sourceB) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/matchup`,
                      {
                        method: 'PUT',
                        body: JSON.stringify({ sourceA, sourceB }),
                      }
                    );
                    setState(updated);
                    showToast('ok', `ম্যাচ ${toBn(no)}-এর দল পরিবর্তন হয়েছে`);
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'পরিবর্তন করা যায়নি');
                  }
                }}
                onSaveInfo={async (no, info) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/info`,
                      {
                        method: 'PUT',
                        body: JSON.stringify(info),
                      }
                    );
                    setState(updated);
                    showToast('ok', `ম্যাচ ${toBn(no)}-এর সময় ও ভেন্যু সেভ হয়েছে`);
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'সেভ করা যায়নি');
                  }
                }}
                onDeleteMatch={async (no) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}`,
                      { method: 'DELETE' }
                    );
                    setState(updated);
                    showToast('ok', `ম্যাচ ${toBn(no)} ডিলিট হয়েছে`);
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'ডিলিট করা যায়নি');
                  }
                }}
                onStartMatch={async (no) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/start`,
                      { method: 'POST' }
                    );
                    setState(updated);
                    showToast('ok', `ম্যাচ ${toBn(no)} শুরু হয়েছে`);
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'শুরু করা যায়নি');
                  }
                }}
                onTogglePauseMatch={async (no, paused) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/pause`,
                      { method: 'POST', body: JSON.stringify({ paused }) }
                    );
                    setState(updated);
                    showToast('ok', paused ? 'সময় থামানো হয়েছে' : 'সময় আবার চালু হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'পরিবর্তন করা যায়নি');
                  }
                }}
                onSetPeriod={async (no, period) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/period`,
                      { method: 'POST', body: JSON.stringify({ period }) }
                    );
                    setState(updated);
                    const labels: Record<string, string> = {
                      HT: 'হাফটাইম বিরতি শুরু',
                      '2H': '২য় অর্ধ শুরু হয়েছে',
                      ET1: 'এক্সট্রা টাইম ১ম অর্ধ শুরু হয়েছে',
                      ET_HT: 'এক্সট্রা টাইম হাফটাইম',
                      ET2: 'এক্সট্রা টাইম ২য় অর্ধ শুরু হয়েছে',
                      PEN: 'পেনাল্টি শুটআউট শুরু হয়েছে',
                    };
                    showToast('ok', labels[period] ?? 'আপডেট হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'পরিবর্তন করা যায়নি');
                  }
                }}
                onAddEvent={async (no, ev) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/events`,
                      { method: 'POST', body: JSON.stringify(ev) }
                    );
                    setState(updated);
                    showToast('ok', 'ইভেন্ট যুক্ত হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'যোগ করা যায়নি');
                  }
                }}
                onRemoveEvent={async (no, eventId) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/events/${eventId}`,
                      { method: 'DELETE' }
                    );
                    setState(updated);
                    showToast('ok', 'ইভেন্ট সরানো হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'সরানো যায়নি');
                  }
                }}
                onSaveLineup={async (no, lineup) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/lineup`,
                      { method: 'PUT', body: JSON.stringify(lineup) }
                    );
                    setState(updated);
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'সেভ হয়নি');
                  }
                }}
                onSetMotm={async (no, motm) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/matches/${no}/motm`,
                      {
                        method: 'PUT',
                        body: JSON.stringify(motm ?? { teamId: '', playerId: '' }),
                      }
                    );
                    setState(updated);
                    showToast('ok', motm ? 'ম্যান অব দ্য ম্যাচ সেভ হয়েছে' : 'ম্যান অব দ্য ম্যাচ সরানো হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'সেভ হয়নি');
                  }
                }}
              />
            ))}
          </div>
        )}

        {tab === 'teams' && (() => {
          const topScorers = getTournamentTopScorers(state);
          const goalCounts: Record<string, number> = {};
          for (const s of topScorers) {
            goalCounts[`${s.team.id}:${s.player.id}`] = s.goals;
          }
          return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sortedTeams.map((team) => (
              <DynamicTeamCard
                key={team.id}
                team={team}
                goalCounts={goalCounts}
                onUpdate={async (id, patch) => {
                  try {
                    const updated = await apiCall(`/api/tournaments/${state.slug}/teams/${id}`, {
                      method: 'PUT',
                      body: JSON.stringify(patch),
                    });
                    setState(updated);
                    showToast('ok', 'দলের তথ্য সেভ হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'সেভ হয়নি');
                  }
                }}
                onUploadLogo={async (id, dataUrl) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/teams/${id}/logo`,
                      {
                        method: 'POST',
                        body: JSON.stringify({ dataUrl }),
                      }
                    );
                    setState(updated);
                    showToast('ok', 'লোগো আপলোড হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'লোগো আপলোড হয়নি');
                  }
                }}
                onRemoveLogo={async (id) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/teams/${id}/logo`,
                      { method: 'DELETE' }
                    );
                    setState(updated);
                    showToast('ok', 'লোগো সরানো হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'সরানো যায়নি');
                  }
                }}
                onAddPlayer={async (id, player) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/teams/${id}/players`,
                      { method: 'POST', body: JSON.stringify(player) }
                    );
                    setState(updated);
                    showToast('ok', 'খেলোয়াড় যুক্ত হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'যোগ করা যায়নি');
                  }
                }}
                onUpdatePlayer={async (id, playerId, player) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/teams/${id}/players/${playerId}`,
                      { method: 'PUT', body: JSON.stringify(player) }
                    );
                    setState(updated);
                    showToast('ok', 'খেলোয়াড়ের তথ্য আপডেট হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'আপডেট করা যায়নি');
                  }
                }}
                onRemovePlayer={async (id, playerId) => {
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/teams/${id}/players/${playerId}`,
                      { method: 'DELETE' }
                    );
                    setState(updated);
                    showToast('ok', 'খেলোয়াড় সরানো হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'সরানো যায়নি');
                  }
                }}
              />
            ))}
          </div>
          );
        })()}

        {tab === 'media' && (
          <div className="space-y-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const updated = await apiCall(`/api/tournaments/${state.slug}/settings`, {
                    method: 'PUT',
                    body: JSON.stringify({
                      title: titleDraft,
                      subtitle: subtitleDraft,
                      venue: venueDraft,
                      venues: venuesDraft,
                      halfMinutes: halfMinutesDraft,
                      etHalfMinutes: etHalfMinutesDraft,
                    }),
                  });
                  setState(updated);
                  showToast('ok', 'তথ্য সেভ হয়েছে');
                } catch (err) {
                  showToast('err', err instanceof Error ? err.message : 'সেভ হয়নি');
                }
              }}
              className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-5 space-y-4"
            >
              <h3 className="font-bangla-display text-lg font-bold text-white">টুর্নামেন্টের তথ্য</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8d97c4] mb-1">শিরোনাম</label>
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8d97c4] mb-1">ভেন্যু</label>
                  <input
                    type="text"
                    value={venueDraft}
                    onChange={(e) => setVenueDraft(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#8d97c4] mb-1">সাবটাইটেল</label>
                  <input
                    type="text"
                    value={subtitleDraft}
                    onChange={(e) => setSubtitleDraft(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-2 space-y-2 pt-2 border-t border-white/10">
                  <label className="block text-xs font-semibold text-cyan-300">
                    প্রতি হাফের সময় (মিনিট) — মোট ম্যাচ {toBn(halfMinutesDraft * 2)} মিনিট
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[20, 30, 35, 45].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setHalfMinutesDraft(m)}
                        className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                          halfMinutesDraft === m
                            ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                            : 'bg-white/[0.05] text-white border-white/15'
                        }`}
                      >
                        {toBn(m)} মিনিট
                      </button>
                    ))}
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={halfMinutesDraft}
                      onChange={(e) =>
                        setHalfMinutesDraft(Math.max(5, Math.min(60, Number(e.target.value) || 45)))
                      }
                      className="w-20 min-h-[36px] rounded-xl bg-white/[0.06] border border-white/15 px-2 text-xs text-center text-white"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2 space-y-2 pt-2 border-t border-white/10">
                  <label className="block text-xs font-semibold text-indigo-300">
                    এক্সট্রা টাইম প্রতি হাফের সময় (মিনিট) — মোট ET {toBn(etHalfMinutesDraft * 2)} মিনিট
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[5, 10, 15].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setEtHalfMinutesDraft(m)}
                        className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                          etHalfMinutesDraft === m
                            ? 'bg-indigo-400 text-slate-950 border-indigo-300'
                            : 'bg-white/[0.05] text-white border-white/15'
                        }`}
                      >
                        {toBn(m)} মিনিট
                      </button>
                    ))}
                    <input
                      type="number"
                      min={5}
                      max={30}
                      value={etHalfMinutesDraft}
                      onChange={(e) =>
                        setEtHalfMinutesDraft(
                          Math.max(5, Math.min(30, Number(e.target.value) || 15))
                        )
                      }
                      className="w-20 min-h-[36px] rounded-xl bg-white/[0.06] border border-white/15 px-2 text-xs text-center text-white"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2 space-y-2.5 pt-2 border-t border-white/10">
                  <label className="block text-xs font-semibold text-[#ffcf4a]">
                    ম্যাচের জন্য একাধিক ভেন্যু যোগ করুন (প্রতি ম্যাচে সিলেক্ট করা যাবে)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newVenueInput}
                      onChange={(e) => setNewVenueInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const v = newVenueInput.trim();
                          if (v && !venuesDraft.includes(v)) {
                            setVenuesDraft((prev) => [...prev, v]);
                            setNewVenueInput('');
                          }
                        }
                      }}
                      placeholder="নতুন ভেন্যু / মাঠের নাম লিখুন"
                      className="flex-1 min-h-[40px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = newVenueInput.trim();
                        if (v && !venuesDraft.includes(v)) {
                          setVenuesDraft((prev) => [...prev, v]);
                          setNewVenueInput('');
                        }
                      }}
                      className="min-h-[40px] px-4 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-white cursor-pointer"
                    >
                      যোগ করুন
                    </button>
                  </div>
                  {venuesDraft.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {venuesDraft.map((v) => (
                        <span
                          key={v}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] border border-white/15 text-xs text-white"
                        >
                          <span>📍 {v}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setVenuesDraft((prev) => prev.filter((item) => item !== v))
                            }
                            className="text-rose-300 hover:text-rose-200 font-bold cursor-pointer"
                            title="সরান"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 cursor-pointer"
              >
                তথ্য সেভ করুন
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(
                [
                  ['banner', 'ব্যানার ছবি', state.bannerDataUrl, bannerRef],
                  ['trophy', 'ট্রফির ছবি', state.trophyDataUrl, trophyRef],
                  ['logo', 'নেভবার লোগো', state.logoDataUrl, logoRef],
                ] as const
              ).map(([kind, label, current, inputRef]) => (
                <div
                  key={kind}
                  className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 space-y-3"
                >
                  <div className="text-sm font-semibold text-white">{label}</div>
                  {current ? (
                    <img
                      src={current}
                      alt={label}
                      className="w-full h-32 object-contain rounded-xl bg-white/5 p-2"
                    />
                  ) : (
                    <div className="w-full h-32 rounded-xl border border-dashed border-white/15 grid place-items-center text-xs text-[#8d97c4]">
                      কোনো ছবি নেই
                    </div>
                  )}
                  <input
                    ref={inputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        const dataUrl = await readFileAsDataUrl(f);
                        const updated = await apiCall(
                          `/api/tournaments/${state.slug}/media/${kind}`,
                          {
                            method: 'POST',
                            body: JSON.stringify({ dataUrl }),
                          }
                        );
                        setState(updated);
                        showToast('ok', `${label} আপলোড হয়েছে`);
                      } catch (err) {
                        showToast('err', err instanceof Error ? err.message : 'আপলোড হয়নি');
                      }
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="min-h-[38px] px-3 rounded-xl text-xs font-semibold bg-white/10 text-white cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      আপলোড
                    </button>
                    {current && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const updated = await apiCall(
                              `/api/tournaments/${state.slug}/media/${kind}`,
                              { method: 'DELETE' }
                            );
                            setState(updated);
                            showToast('ok', `${label} সরানো হয়েছে`);
                          } catch (err) {
                            showToast('err', err instanceof Error ? err.message : 'সরানো যায়নি');
                          }
                        }}
                        className="min-h-[38px] px-3 rounded-xl text-xs text-rose-300 border border-rose-400/20 cursor-pointer inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        সরান
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Co-organizers / Moderators */}
            <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-white">কো-অর্গানাইজার / মডারেটর</h3>
                <p className="text-xs text-[#8d97c4]">
                  অন্য কোনো রেজিস্টার্ড ইউজারের ইমেইল যোগ করলে তিনিও এই টুর্নামেন্টের স্কোর, ম্যাচ ও দল পরিচালনা করতে পারবেন (শুধুমাত্র মূল মালিক টুর্নামেন্ট মুছতে বা মডারেটর সরাতে পারবেন)।
                </p>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!modEmail.trim()) return;
                  setModBusy(true);
                  try {
                    const updated = await apiCall(
                      `/api/tournaments/${state.slug}/moderators`,
                      {
                        method: 'POST',
                        body: JSON.stringify({ email: modEmail.trim() }),
                      }
                    );
                    setState(updated);
                    setModEmail('');
                    showToast('ok', 'কো-অর্গানাইজার যুক্ত হয়েছে');
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'যোগ করা যায়নি');
                  } finally {
                    setModBusy(false);
                  }
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="email"
                  required
                  value={modEmail}
                  onChange={(e) => setModEmail(e.target.value)}
                  placeholder="রেজিস্টার্ড ইউজারের ইমেইল লিখুন"
                  className="w-full sm:flex-1 min-w-0 min-h-[40px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  disabled={modBusy}
                  className="min-h-[40px] px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 cursor-pointer disabled:opacity-50"
                >
                  {modBusy ? 'যোগ হচ্ছে...' : 'মডারেটর যোগ করুন'}
                </button>
              </form>

              {(state.moderators ?? []).length > 0 ? (
                <div className="space-y-2">
                  {(state.moderators ?? []).map((mod) => (
                    <div
                      key={mod.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] border border-white/10 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{mod.name}</div>
                        <div className="text-[11px] text-[#8d97c4] truncate">{mod.email}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const updated = await apiCall(
                              `/api/tournaments/${state.slug}/moderators/${mod.id}`,
                              { method: 'DELETE' }
                            );
                            setState(updated);
                            showToast('ok', 'মডারেটর সরানো হয়েছে');
                          } catch (err) {
                            showToast('err', err instanceof Error ? err.message : 'সরানো যায়নি');
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-rose-300 border border-rose-400/20 hover:bg-rose-500/10 cursor-pointer shrink-0"
                      >
                        সরান
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[#8d97c4]">কোনো কো-অর্গানাইজার যুক্ত নেই।</div>
              )}
            </div>
          </div>
        )}
      </main>

      {showQrModal && (
        <TournamentQrModal
          slug={state.slug}
          title={state.title}
          venue={state.venue}
          url={getPublicTournamentUrl(state.slug)}
          onClose={() => setShowQrModal(false)}
        />
      )}
    </div>
  );
}
