import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Lock,
  LogOut,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  Trophy,
  Upload,
  Users,
} from 'lucide-react';
import type {
  AuthStatusResponse,
  DynamicTournamentSummary,
  MatchRecord,
  MatchSource,
  PublicTournamentState,
  ScheduleDay,
  TeamInfo,
  TournamentSettings,
} from '../types/tournament.ts';
import {
  MATCH_DEFS,
  MATCH_NUMBERS,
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

type AdminTab = 'super' | 'matches' | 'teams' | 'media' | 'security';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

async function readTeamLogoAsDataUrl(file: File): Promise<string> {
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

function parseScoreInput(raw: string): number | null {
  const normalized = raw
    .trim()
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  if (normalized === '') return null;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(99, Math.floor(n)));
}

function encodeSource(src: MatchSource): string {
  return typeof src === 'string' ? `team:${src}` : `winner:${src.w}`;
}

function decodeSource(val: string): MatchSource {
  if (val.startsWith('winner:')) return { w: Number(val.slice(7)) };
  return val.slice(5);
}

function MatchAdminCard({
  matchNo,
  state,
  scheduleMap,
  onSave,
  onSaveMatchup,
}: {
  matchNo: number;
  state: PublicTournamentState;
  scheduleMap: Record<number, { dateShort: string; date: string; time: string }>;
  onSave: (
    no: number,
    payload:
      | { sa: number; sb: number; pa: number | null; pb: number | null; done: boolean; w: 0 | 1 | null }
      | { reset: true }
  ) => Promise<void>;
  onSaveMatchup: (no: number, sourceA: MatchSource, sourceB: MatchSource) => Promise<void>;
}) {
  const [teamAId, teamBId] = resolveMatchTeams(matchNo, state.matches, new Set(), state.matchDefs);
  const teamA = teamAId ? state.teams[teamAId] : null;
  const teamB = teamBId ? state.teams[teamBId] : null;
  const rec = state.matches[matchNo];
  const winnerIdx = getWinnerIndex(matchNo, state.matches, state.matchDefs);
  const done = Boolean(rec?.done) && winnerIdx !== null;
  const hasScore = isValidScore(rec?.sa) && isValidScore(rec?.sb);
  const isLive = hasScore && !done;

  const [scoreA, setScoreA] = useState<string>(isValidScore(rec?.sa) ? String(rec.sa) : '');
  const [scoreB, setScoreB] = useState<string>(isValidScore(rec?.sb) ? String(rec.sb) : '');
  const [penA, setPenA] = useState<string>(isValidScore(rec?.pa) ? String(rec.pa) : '');
  const [penB, setPenB] = useState<string>(isValidScore(rec?.pb) ? String(rec.pb) : '');
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setScoreA(isValidScore(rec?.sa) ? String(rec.sa) : '');
    setScoreB(isValidScore(rec?.sb) ? String(rec.sb) : '');
    setPenA(isValidScore(rec?.pa) ? String(rec.pa) : '');
    setPenB(isValidScore(rec?.pb) ? String(rec.pb) : '');
    setConfirmReset(false);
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
  const canFinalize = validNums && (!isDraw || penWinnerIdx !== null);

  const round = ROUND_META[matchNo];
  const sched = scheduleMap[matchNo];
  const def = (state.matchDefs ?? MATCH_DEFS)[matchNo] ?? MATCH_DEFS[matchNo];
  const fromA = typeof def[0] === 'string' ? undefined : def[0].w;
  const fromB = typeof def[1] === 'string' ? undefined : def[1].w;

  const [editingMatchup, setEditingMatchup] = useState(false);
  const [srcA, setSrcA] = useState<string>(() => encodeSource(def[0]));
  const [srcB, setSrcB] = useState<string>(() => encodeSource(def[1]));

  useEffect(() => {
    setSrcA(encodeSource(def[0]));
    setSrcB(encodeSource(def[1]));
  }, [def]);

  const handleAction = async (mode: 'live' | 'final' | 'reopen' | 'reset') => {
    setBusy(true);
    try {
      if (mode === 'reset') {
        await onSave(matchNo, { reset: true });
        setConfirmReset(false);
      } else if (mode === 'reopen' && rec) {
        await onSave(matchNo, {
          sa: rec.sa ?? 0,
          sb: rec.sb ?? 0,
          pa: rec.pa ?? null,
          pb: rec.pb ?? null,
          done: false,
          w: rec.w,
        });
      } else if (validNums) {
        await onSave(matchNo, {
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
    <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-bangla-display font-bold text-[#ffcf4a] tabular-nums">
            ম্যাচ {toBn(matchNo)}
          </span>
          <span className="text-white/30">·</span>
          <span className="text-[#8d97c4]">{round.label}</span>
          {sched && (
            <>
              <span className="text-white/30">·</span>
              <span className="text-xs text-[#8d97c4]">
                {sched.dateShort}, {sched.time}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setEditingMatchup((v) => !v)}
            className="px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.05] text-[#8d97c4] hover:text-white cursor-pointer"
          >
            {editingMatchup ? 'বন্ধ' : 'দল বদলান'}
          </button>
          {done && <span className="text-[#b6ff3b]">সম্পন্ন</span>}
          {isLive && <span className="text-[#22d3ee]">লাইভ চলছে</span>}
          {!done && !isLive && <span className="text-[#8d97c4]">অপেক্ষমান</span>}
        </div>
      </div>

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
              {MATCH_NUMBERS.filter((n) => n !== matchNo).map((n) => (
                <option key={n} value={`winner:${n}`}>
                  বিজয়ী, ম্যাচ {toBn(n)}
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
              {MATCH_NUMBERS.filter((n) => n !== matchNo).map((n) => (
                <option key={n} value={`winner:${n}`}>
                  বিজয়ী, ম্যাচ {toBn(n)}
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
                await onSaveMatchup(matchNo, decodeSource(srcA), decodeSource(srcB));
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
        <div className="rounded-xl bg-white/[0.03] border border-dashed border-white/15 p-3.5 text-sm text-[#8d97c4]">
          <div className="space-y-1">
            <div>
              দল ১: {teamA ? teamA.name : `বিজয়ী, ম্যাচ ${toBn(fromA ?? '')}`}
            </div>
            <div>
              দল ২: {teamB ? teamB.name : `বিজয়ী, ম্যাচ ${toBn(fromB ?? '')}`}
            </div>
          </div>
          <p className="mt-2 text-xs text-white/50">
            আগের রাউন্ডের ম্যাচ ফাইনাল হলেই এখানে স্কোর আপডেট করা যাবে।
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Team A row */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {teamA.logo ? (
                <img
                  src={getTeamLogoSrc(teamA.logo)}
                  alt={teamA.name}
                  className="w-8 h-8 rounded-full bg-white object-contain p-0.5 shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span
                  className="w-8 h-8 rounded-full grid place-items-center text-xs font-bold text-white shrink-0"
                  style={{
                    background: `linear-gradient(135deg, hsl(${teamA.hue} 85% 62%), hsl(${teamA.hue + 40} 80% 42%))`,
                  }}
                >
                  {teamA.short}
                </span>
              )}
              <span
                className={`text-sm font-medium truncate ${
                  done && winnerIdx === 0 ? 'text-[#b6ff3b] font-semibold' : 'text-[#f3f5ff]'
                }`}
              >
                {teamA.name}
              </span>
            </div>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`${teamA.name} স্কোর`}
              value={scoreA}
              onChange={(e) => setScoreA(e.target.value)}
              placeholder="০"
              className="w-20 min-h-[44px] rounded-xl bg-white/[0.07] border border-white/15 text-center text-lg font-bold text-white tabular-nums focus:outline-none focus:border-cyan-400"
            />
          </div>

          {/* Team B row */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {teamB.logo ? (
                <img
                  src={getTeamLogoSrc(teamB.logo)}
                  alt={teamB.name}
                  className="w-8 h-8 rounded-full bg-white object-contain p-0.5 shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span
                  className="w-8 h-8 rounded-full grid place-items-center text-xs font-bold text-white shrink-0"
                  style={{
                    background: `linear-gradient(135deg, hsl(${teamB.hue} 85% 62%), hsl(${teamB.hue + 40} 80% 42%))`,
                  }}
                >
                  {teamB.short}
                </span>
              )}
              <span
                className={`text-sm font-medium truncate ${
                  done && winnerIdx === 1 ? 'text-[#b6ff3b] font-semibold' : 'text-[#f3f5ff]'
                }`}
              >
                {teamB.name}
              </span>
            </div>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`${teamB.name} স্কোর`}
              value={scoreB}
              onChange={(e) => setScoreB(e.target.value)}
              placeholder="০"
              className="w-20 min-h-[44px] rounded-xl bg-white/[0.07] border border-white/15 text-center text-lg font-bold text-white tabular-nums focus:outline-none focus:border-cyan-400"
            />
          </div>

          {/* Tiebreaker / Penalty score inputs when match score is tied */}
          {isDraw && (
            <div className="bg-amber-500/10 border border-amber-400/25 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-200">
                  স্কোর সমান — টাইব্রেকার / পেনাল্টি স্কোর দিন
                </span>
                {penWinnerIdx !== null && (
                  <span className="text-xs font-semibold text-[#b6ff3b]">
                    পেনাল্টি: {penWinnerIdx === 0 ? teamA.name : teamB.name} জয়ী
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0a0f25]/80 border border-white/10 px-3 py-1.5">
                  <label htmlFor={`pen-a-${matchNo}`} className="text-xs text-slate-200 truncate">
                    {teamA.name}
                  </label>
                  <input
                    id={`pen-a-${matchNo}`}
                    type="text"
                    inputMode="numeric"
                    value={penA}
                    onChange={(e) => setPenA(e.target.value)}
                    placeholder="০"
                    className="w-16 min-h-[40px] rounded-lg bg-white/[0.08] border border-white/15 text-center text-base font-bold text-white tabular-nums focus:outline-none focus:border-amber-300"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0a0f25]/80 border border-white/10 px-3 py-1.5">
                  <label htmlFor={`pen-b-${matchNo}`} className="text-xs text-slate-200 truncate">
                    {teamB.name}
                  </label>
                  <input
                    id={`pen-b-${matchNo}`}
                    type="text"
                    inputMode="numeric"
                    value={penB}
                    onChange={(e) => setPenB(e.target.value)}
                    placeholder="০"
                    className="w-16 min-h-[40px] rounded-lg bg-white/[0.08] border border-white/15 text-center text-base font-bold text-white tabular-nums focus:outline-none focus:border-amber-300"
                  />
                </div>
              </div>

              {validPenNums && parsedPenA === parsedPenB && (
                <p className="text-xs text-rose-300">
                  টাইব্রেকার স্কোর সমান হতে পারবে না — বিজয়ী দলের স্কোর বেশি দিন।
                </p>
              )}
            </div>
          )}

          {/* Action buttons */}
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              disabled={busy || !validNums}
              onClick={() => handleAction('live')}
              className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              লাইভ স্কোর সেভ
            </button>
            <button
              type="button"
              disabled={busy || !canFinalize}
              onClick={() => handleAction('final')}
              className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 rounded-xl text-sm font-semibold bg-[#b6ff3b] text-[#0a1200] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              ফাইনাল করুন
            </button>
            {done && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction('reopen')}
                className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-medium border border-white/15 bg-white/[0.06] text-white hover:bg-white/10 cursor-pointer whitespace-nowrap"
              >
                আবার খুলুন
              </button>
            )}
            {(hasScore || done) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!confirmReset) {
                    setConfirmReset(true);
                  } else {
                    handleAction('reset');
                  }
                }}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-medium border cursor-pointer whitespace-nowrap ${
                  confirmReset
                    ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                    : 'border-white/15 bg-transparent text-[#8d97c4] hover:text-white'
                }`}
              >
                {confirmReset ? 'নিশ্চিত? আবার চাপুন' : 'রিসেট'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TeamAdminCard({
  team,
  onUpdateTeam,
  onUploadLogo,
  onRemoveLogo,
}: {
  team: TeamInfo;
  onUpdateTeam: (id: string, patch: { name: string; short: string; hue: number }) => Promise<void>;
  onUploadLogo: (id: string, dataUrl: string) => Promise<void>;
  onRemoveLogo: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(team.name);
  const [short, setShort] = useState(team.short);
  const [hue, setHue] = useState(team.hue);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(team.name);
    setShort(team.short);
    setHue(team.hue);
  }, [team.name, team.short, team.hue]);

  const dirty = name !== team.name || short !== team.short || hue !== team.hue;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onUpdateTeam(team.id, { name, short, hue });
    } finally {
      setSaving(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setSaving(true);
    try {
      const dataUrl = await readTeamLogoAsDataUrl(file);
      await onUploadLogo(team.id, dataUrl);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 space-y-3.5">
      <div className="flex items-center gap-3">
        {team.logo ? (
          <img
            src={getTeamLogoSrc(team.logo)}
            alt={team.name}
            className="w-11 h-11 rounded-full bg-white object-contain p-1 shrink-0"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span
            className="w-11 h-11 rounded-full grid place-items-center text-sm font-bold text-white shrink-0"
            style={{
              background: `linear-gradient(135deg, hsl(${hue} 85% 62%), hsl(${hue + 40} 80% 42%))`,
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

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
        <div className="sm:col-span-3">
          <label className="block text-xs text-[#8d97c4] mb-1">বিশ্ববিদ্যালয়ের নাম</label>
          <input
            type="text"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
          />
        </div>
        <div>
          <label className="block text-xs text-[#8d97c4] mb-1">সংক্ষিপ্ত</label>
          <input
            type="text"
            value={short}
            maxLength={4}
            onChange={(e) => setShort(e.target.value)}
            className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white text-center focus:outline-none focus:border-cyan-400"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              handleFile(f);
            }}
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => fileRef.current?.click()}
            className="min-h-[42px] px-3 py-1.5 rounded-xl text-xs font-semibold border border-white/15 bg-white/[0.06] text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {team.logo ? 'লোগো বদলান' : 'লোগো আপলোড'}
          </button>
          {team.logo && (
            <button
              type="button"
              disabled={saving}
              onClick={() => onRemoveLogo(team.id)}
              className="min-h-[42px] px-3 py-1.5 rounded-xl text-xs font-medium border border-rose-400/25 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
            >
              লোগো সরান
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={saving || !dirty}
          onClick={handleSave}
          className="min-h-[42px] px-4 py-1.5 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
        >
          <Save className="w-3.5 h-3.5" />
          সেভ
        </button>
      </div>
    </div>
  );
}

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

  const [state, setState] = useState<PublicTournamentState | null>(null);
  const [tab, setTab] = useState<AdminTab>('super');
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
  const [roundFilter, setRoundFilter] = useState<'all' | RoundKey>('all');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Settings & schedule draft
  const [settingsDraft, setSettingsDraft] = useState<TournamentSettings | null>(null);
  const [scheduleDraft, setScheduleDraft] = useState<ScheduleDay[]>([]);
  const bannerFileRef = useRef<HTMLInputElement>(null);
  const trophyFileRef = useRef<HTMLInputElement>(null);
  const logoFileRef = useRef<HTMLInputElement>(null);

  // Change password state
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmAllReset, setConfirmAllReset] = useState(false);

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

  const fetchTournament = useCallback(async () => {
    const res = await fetch('/api/tournament', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as PublicTournamentState;
      setState(data);
      setSettingsDraft(data.settings);
      setScheduleDraft(data.schedule);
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
      fetchTournament();
      fetchSuperOverview(token);
    }
  }, [authStatus?.authenticated, fetchTournament, fetchSuperOverview, token]);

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

  const handleMatchSave = async (
    no: number,
    payload:
      | { sa: number; sb: number; pa: number | null; pb: number | null; done: boolean; w: 0 | 1 | null }
      | { reset: true }
  ) => {
    try {
      const updated = (await apiCall(`/api/admin/matches/${no}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', `ম্যাচ ${toBn(no)} আপডেট হয়েছে`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'আপডেট করা যায়নি');
    }
  };

  const handleMatchupSave = async (no: number, sourceA: MatchSource, sourceB: MatchSource) => {
    try {
      const updated = (await apiCall(`/api/admin/matches/${no}/matchup`, {
        method: 'PUT',
        body: JSON.stringify({ sourceA, sourceB }),
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', `ম্যাচ ${toBn(no)}-এর দল পরিবর্তন হয়েছে`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'পরিবর্তন করা যায়নি');
    }
  };

  const handleTeamUpdate = async (
    id: string,
    patch: { name: string; short: string; hue: number }
  ) => {
    try {
      const updated = (await apiCall(`/api/admin/teams/${id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'দলের তথ্য সেভ হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'সেভ করা যায়নি');
    }
  };

  const handleTeamLogoUpload = async (id: string, dataUrl: string) => {
    try {
      const updated = (await apiCall(`/api/admin/teams/${id}/logo`, {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'লোগো আপলোড হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'লোগো আপলোড হয়নি');
    }
  };

  const handleTeamLogoRemove = async (id: string) => {
    try {
      const updated = (await apiCall(`/api/admin/teams/${id}/logo`, {
        method: 'DELETE',
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'লোগো সরানো হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'লোগো সরানো যায়নি');
    }
  };

  const handleBannerUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const updated = (await apiCall('/api/admin/banner', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'ব্যানার ছবি আপলোড হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'ছবি আপলোড হয়নি');
    }
  };

  const handleBannerRemove = async () => {
    try {
      const updated = (await apiCall('/api/admin/banner', {
        method: 'DELETE',
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'ব্যানার ছবি সরানো হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'সরানো যায়নি');
    }
  };

  const handleTrophyUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const updated = (await apiCall('/api/admin/trophy', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'ট্রফির ছবি আপলোড হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'ছবি আপলোড হয়নি');
    }
  };

  const handleTrophyRemove = async () => {
    try {
      const updated = (await apiCall('/api/admin/trophy', {
        method: 'DELETE',
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'ট্রফির ছবি সরানো হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'সরানো যায়নি');
    }
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const updated = (await apiCall('/api/admin/logo', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'নেভবার লোগো আপলোড হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'লোগো আপলোড হয়নি');
    }
  };

  const handleLogoRemove = async () => {
    try {
      const updated = (await apiCall('/api/admin/logo', {
        method: 'DELETE',
      })) as PublicTournamentState;
      setState(updated);
      showToast('ok', 'কাস্টম নেভবার লোগো সরানো হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'সরানো যায়নি');
    }
  };

  const handleSaveSettingsAndSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    try {
      const updated = (await apiCall('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: settingsDraft, schedule: scheduleDraft }),
      })) as PublicTournamentState;
      setState(updated);
      setSettingsDraft(updated.settings);
      setScheduleDraft(updated.schedule);
      showToast('ok', 'তথ্য ও খেলার সূচি সেভ হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'সেভ করা যায়নি');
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

  const handleResetAllMatches = async () => {
    if (!confirmAllReset) {
      setConfirmAllReset(true);
      return;
    }
    try {
      const updated = (await apiCall('/api/admin/reset-matches', {
        method: 'POST',
      })) as PublicTournamentState;
      setState(updated);
      setConfirmAllReset(false);
      showToast('ok', 'সব ম্যাচের স্কোর রিসেট করা হয়েছে');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'রিসেট করা যায়নি');
    }
  };

  const scheduleMap = useMemo(
    () => (state ? buildScheduleMap(state.schedule) : {}),
    [state]
  );

  const stats = useMemo(() => {
    if (!state) return { total: 11, live: 0, done: 0, pending: 11 };
    let live = 0;
    let done = 0;
    for (const no of MATCH_NUMBERS) {
      const rec = state.matches[no] as MatchRecord | undefined;
      const wi = getWinnerIndex(no, state.matches);
      if (rec?.done && wi !== null) done++;
      else if (isValidScore(rec?.sa) && isValidScore(rec?.sb)) live++;
    }
    return { total: 11, live, done, pending: 11 - live - done };
  }, [state]);

  // Loading auth status
  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="w-9 h-9 rounded-full border-2 border-cyan-400/40 border-t-cyan-300 animate-spin" />
      </div>
    );
  }

  // Login / First-run Setup Gate
  if (!authStatus.authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-[#0e142d]/95 border border-white/12 p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#7c5cff] to-[#ff4fa3] grid place-items-center text-white shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bangla-display text-xl font-bold text-white">
                {authStatus.envRequired
                  ? 'এনভায়রনমেন্ট কনফিগারেশন প্রয়োজন'
                  : authStatus.needsSetup
                    ? 'অ্যাডমিন পাসওয়ার্ড সেটআপ'
                    : 'অ্যাডমিন ড্যাশবোর্ড লগইন'}
              </h1>
              <p className="text-xs text-[#8d97c4] mt-0.5">
                {authStatus.envRequired
                  ? 'অ্যাডমিন পাসওয়ার্ড কোডে সংরক্ষিত নয়'
                  : authStatus.needsSetup
                    ? 'প্রথমবার প্রবেশের জন্য একটি নিরাপদ পাসওয়ার্ড তৈরি করুন'
                    : 'টুর্নামেন্ট পরিচালনার জন্য অ্যাডমিন পাসওয়ার্ড দিন'}
              </p>
            </div>
          </div>

          {authStatus.envRequired ? (
            <div className="space-y-3 rounded-2xl bg-amber-500/10 border border-amber-400/30 p-4 text-xs sm:text-sm text-amber-100 leading-relaxed">
              <p>
                নিরাপত্তার জন্য অ্যাডমিন পাসওয়ার্ড কোডে রাখা হয়নি। Vercel ড্যাশবোর্ডে এই প্রোজেক্টের{' '}
                <strong className="text-white">Settings → Environment Variables</strong>-এ নিচের ভেরিয়েবল দুটি যোগ করে পুনরায় ডিপ্লয় করুন:
              </p>
              <ul className="space-y-1 text-xs text-amber-200/95 font-mono bg-black/30 rounded-xl p-3">
                <li>ADMIN_PASSWORD = আপনার_পছন্দের_পাসওয়ার্ড</li>
                <li>SESSION_SECRET = দীর্ঘ_র‍্যান্ডম_টেক্সট</li>
              </ul>
            </div>
          ) : (
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div>
                <label htmlFor="adm-pw" className="block text-sm text-[#f3f5ff] mb-1.5">
                  {authStatus.needsSetup ? 'নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'অ্যাডমিন পাসওয়ার্ড'}
                </label>
                <div className="relative">
                  <input
                    id="adm-pw"
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete={authStatus.needsSetup ? 'new-password' : 'current-password'}
                    className="w-full min-h-[46px] rounded-xl bg-white/[0.06] border border-white/15 pl-3.5 pr-11 text-sm text-white focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] grid place-items-center text-[#8d97c4] hover:text-white cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {authStatus.needsSetup && (
                <div>
                  <label htmlFor="adm-pw2" className="block text-sm text-[#f3f5ff] mb-1.5">
                    পাসওয়ার্ড নিশ্চিত করুন
                  </label>
                  <input
                    id="adm-pw2"
                    type={showPass ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    className="w-full min-h-[46px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
              )}

              {authError && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3.5 py-2.5 text-xs text-rose-200">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white font-semibold text-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                {authLoading
                  ? 'যাচাই হচ্ছে…'
                  : authStatus.needsSetup
                    ? 'পাসওয়ার্ড সংরক্ষণ ও প্রবেশ করুন'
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
              টুর্নামেন্ট ব্র্যাকেটে ফিরে যান
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!state || !settingsDraft) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="w-9 h-9 rounded-full border-2 border-cyan-400/40 border-t-cyan-300 animate-spin" />
      </div>
    );
  }

  const championId = getWinnerTeamId(49, state.matches);
  const championTeam = championId ? state.teams[championId] : null;
  const filteredMatches = MATCH_NUMBERS.filter(
    (no) => roundFilter === 'all' || ROUND_META[no].key === roundFilter
  );

  const navItems: { id: AdminTab; label: string; shortLabel: string; icon: typeof Trophy }[] = [
    { id: 'super', label: 'KhelaLive কন্ট্রোল', shortLabel: 'KhelaLive', icon: Globe },
    { id: 'matches', label: 'ম্যাচ ও স্কোর', shortLabel: 'ম্যাচ', icon: Trophy },
    { id: 'teams', label: 'দল ও লোগো', shortLabel: 'দল', icon: Users },
    { id: 'media', label: 'ব্যানার ও সূচি', shortLabel: 'সূচি', icon: Calendar },
    { id: 'security', label: 'সুরক্ষা ও রিসেট', shortLabel: 'সুরক্ষা', icon: Shield },
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0b1026]/95 border-r border-white/10 p-5">
        <div className="flex items-center gap-3 pb-5 border-b border-white/10">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ffcf4a] to-[#ff4fa3] grid place-items-center text-[#060a1a] font-bold shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bangla-display text-sm font-bold text-white truncate">
              অ্যাডমিন প্যানেল
            </div>
            <div className="text-xs text-[#8d97c4] truncate">ফুটবল টুর্নামেন্ট ২০২৬</div>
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
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-white/10 space-y-2">
          <button
            type="button"
            onClick={onNavigatePublic}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 rounded-xl text-xs font-semibold border border-white/15 bg-white/[0.05] text-white hover:bg-white/10 cursor-pointer"
          >
            লাইভ সাইট দেখুন
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/10 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            লগআউট
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar (<= 56px height) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between bg-[#0b1026]/90 backdrop-blur-md border-b border-white/10">
        <div className="flex items-center gap-2.5 min-w-0">
          <Trophy className="w-5 h-5 text-[#ffcf4a] shrink-0" />
          <span className="font-bangla-display text-base font-bold text-white truncate">
            অ্যাডমিন ড্যাশবোর্ড
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNavigatePublic}
            className="min-h-[38px] px-3 rounded-lg text-xs font-medium border border-white/15 bg-white/[0.06] text-white cursor-pointer whitespace-nowrap"
          >
            লাইভ সাইট
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="লগআউট"
            className="min-w-[38px] min-h-[38px] grid place-items-center rounded-lg text-rose-300 hover:bg-rose-500/15 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 pb-24 lg:pb-12">
        <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
          {/* Toast feedback */}
          {toast && (
            <div
              role="status"
              className={`fixed top-16 lg:top-5 right-4 z-50 px-4 py-2.5 rounded-xl text-sm font-medium shadow-xl border ${
                toast.type === 'ok'
                  ? 'bg-emerald-950/95 border-emerald-400/40 text-emerald-200'
                  : 'bg-rose-950/95 border-rose-400/40 text-rose-200'
              }`}
            >
              {toast.text}
            </div>
          )}

          {/* KPI Overview */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-3.5">
              <div className="text-xs text-[#8d97c4]">মোট ম্যাচ</div>
              <div className="font-bangla-display text-2xl font-bold text-white mt-1 tabular-nums">
                {toBn(stats.total)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-3.5">
              <div className="text-xs text-[#8d97c4]">লাইভ চলছে</div>
              <div className="font-bangla-display text-2xl font-bold text-[#22d3ee] mt-1 tabular-nums">
                {toBn(stats.live)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-3.5">
              <div className="text-xs text-[#8d97c4]">সম্পন্ন ম্যাচ</div>
              <div className="font-bangla-display text-2xl font-bold text-[#b6ff3b] mt-1 tabular-nums">
                {toBn(stats.done)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-3.5">
              <div className="text-xs text-[#8d97c4]">বাকি আছে</div>
              <div className="font-bangla-display text-2xl font-bold text-[#ffcf4a] mt-1 tabular-nums">
                {toBn(stats.pending)}
              </div>
            </div>
          </div>

          {championTeam && (
            <div className="rounded-2xl bg-gradient-to-r from-[#ffe08a] to-[#ffcf4a] text-[#1a1200] px-4 py-3 flex items-center gap-2.5 font-bangla-display font-bold">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>চ্যাম্পিয়ন: {championTeam.name}</span>
            </div>
          )}

          {/* TAB 0: KHELALIVE SUPER ADMIN */}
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

          {/* TAB 1: MATCHES */}
          {tab === 'matches' && (
            <section className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="font-bangla-display text-xl font-bold text-white">
                  ম্যাচ ও লাইভ স্কোর পরিচালনা
                </h2>
                <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-white/[0.05] border border-white/10">
                  {(
                    [
                      ['all', 'সব'],
                      ['group', 'গ্রুপ'],
                      ['quarter', 'কোয়ার্টার'],
                      ['semi', 'সেমি'],
                      ['final', 'ফাইনাল'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setRoundFilter(key)}
                      className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        roundFilter === key
                          ? 'bg-white text-slate-950'
                          : 'text-[#8d97c4] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredMatches.map((no) => (
                  <MatchAdminCard
                    key={no}
                    matchNo={no}
                    state={state}
                    scheduleMap={scheduleMap}
                    onSave={handleMatchSave}
                    onSaveMatchup={handleMatchupSave}
                  />
                ))}
              </div>
            </section>
          )}

          {/* TAB 2: TEAMS & LOGOS */}
          {tab === 'teams' && (
            <section className="space-y-4">
              <h2 className="font-bangla-display text-xl font-bold text-white">
                ১২টি বিশ্ববিদ্যালয় ও টিম লোগো
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {Object.values(state.teams).map((team) => (
                  <TeamAdminCard
                    key={team.id}
                    team={team}
                    onUpdateTeam={handleTeamUpdate}
                    onUploadLogo={handleTeamLogoUpload}
                    onRemoveLogo={handleTeamLogoRemove}
                  />
                ))}
              </div>
            </section>
          )}

          {/* TAB 3: BANNER & SCHEDULE */}
          {tab === 'media' && (
            <section className="space-y-6">
              {/* Banner card */}
              <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-bangla-display text-lg font-bold text-white flex items-center gap-2">
                    <ImageIcon className="w-5 h-5 text-cyan-300" />
                    টুর্নামেন্ট ব্যানার ছবি
                  </h2>
                  <span className="text-xs text-[#8d97c4]">১৬০০ × ৬০০ প্রস্তাবিত</span>
                </div>

                <div className="aspect-[8/3] rounded-xl overflow-hidden border border-white/12 bg-white/[0.03] grid place-items-center">
                  {state.bannerId ? (
                    <img
                      src={getTeamLogoSrc(state.bannerId)}
                      alt="টুর্নামেন্ট ব্যানার"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="text-sm text-[#8d97c4]">কোনো ব্যানার ছবি আপলোড করা হয়নি</span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    ref={bannerFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleBannerUpload(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => bannerFileRef.current?.click()}
                    className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    {state.bannerId ? 'ছবি পরিবর্তন করুন' : 'ছবি আপলোড করুন'}
                  </button>
                  {state.bannerId && (
                    <button
                      type="button"
                      onClick={handleBannerRemove}
                      className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium border border-rose-400/30 text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      ছবি সরান
                    </button>
                  )}
                </div>
              </div>

              {/* Trophy card */}
              <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-bangla-display text-lg font-bold text-white flex items-center gap-2">
                    <Trophy className="w-5 h-5 text-[#ffcf4a]" />
                    চ্যাম্পিয়নশিপ ট্রফির ছবি
                  </h2>
                  <span className="text-xs text-[#8d97c4]">স্বচ্ছ PNG বা ছবি</span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="w-28 h-36 rounded-xl border border-white/12 bg-white/[0.03] grid place-items-center p-2 shrink-0 mx-auto sm:mx-0">
                    {state.trophyId ? (
                      <img
                        src={getTeamLogoSrc(state.trophyId)}
                        alt="ট্রফির ছবি"
                        className="w-full h-full object-contain"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <Trophy className="w-12 h-12 text-[#ffcf4a]/70" />
                    )}
                  </div>

                  <div className="flex-1 space-y-3">
                    <p className="text-xs text-[#8d97c4]">
                      {state.trophyId
                        ? 'বর্তমানে কাস্টম ট্রফির ছবি পাবলিক ব্র্যাকেটের ফাইনালের উপরে দেখানো হচ্ছে।'
                        : 'কোনো ছবি আপলোড করা হয়নি; ডিফল্ট সোনালী ট্রফি দেখানো হচ্ছে।'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        ref={trophyFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          handleTrophyUpload(f);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => trophyFileRef.current?.click()}
                        className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        {state.trophyId ? 'ট্রফি পরিবর্তন করুন' : 'ট্রফি আপলোড করুন'}
                      </button>
                      {state.trophyId && (
                        <button
                          type="button"
                          onClick={handleTrophyRemove}
                          className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium border border-rose-400/30 text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          ট্রফি সরান
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Navbar Logo card */}
              <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-bangla-display text-lg font-bold text-white flex items-center gap-2">
                    <ImageIcon className="w-5 h-5 text-cyan-300" />
                    নেভবার লোগো
                  </h2>
                  <span className="text-xs text-[#8d97c4]">PNG / JPG / WEBP</span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="h-16 px-3 rounded-xl border border-white/12 bg-white grid place-items-center shrink-0 mx-auto sm:mx-0">
                    <img
                      src={
                        state.logoId
                          ? getTeamLogoSrc(state.logoId)
                          : '/assets/aistudio/1794202427_cb821813.png'
                      }
                      alt="নেভবার লোগো"
                      className="h-12 w-auto object-contain"
                      referrerPolicy="no-referrer"
                    />
                  </div>

                  <div className="flex-1 space-y-3">
                    <p className="text-xs text-[#8d97c4]">
                      {state.logoId
                        ? 'বর্তমানে কাস্টম নেভবার লোগো ব্যবহার করা হচ্ছে।'
                        : 'বর্তমানে ডিফল্ট টুর্নামেন্ট লোগো নেভবারে দেখানো হচ্ছে।'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        ref={logoFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          handleLogoUpload(f);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => logoFileRef.current?.click()}
                        className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        {state.logoId ? 'লোগো পরিবর্তন করুন' : 'কাস্টম লোগো আপলোড করুন'}
                      </button>
                      {state.logoId && (
                        <button
                          type="button"
                          onClick={handleLogoRemove}
                          className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium border border-rose-400/30 text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          ডিফল্টে ফিরুন
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Tournament Settings & Schedule Form */}
              <form
                onSubmit={handleSaveSettingsAndSchedule}
                className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-5"
              >
                <h2 className="font-bangla-display text-lg font-bold text-white">
                  টুর্নামেন্টের শিরোনাম ও ভেন্যু
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs text-[#8d97c4] mb-1">শিরোনাম (লাইন ১)</label>
                    <input
                      type="text"
                      value={settingsDraft.titleLine1}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, titleLine1: e.target.value })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#8d97c4] mb-1">শিরোনাম (লাইন ২)</label>
                    <input
                      type="text"
                      value={settingsDraft.titleLine2}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, titleLine2: e.target.value })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#8d97c4] mb-1">উপ-শিরোনাম</label>
                    <input
                      type="text"
                      value={settingsDraft.subtitle}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, subtitle: e.target.value })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#8d97c4] mb-1">ভেন্যু</label>
                    <input
                      type="text"
                      value={settingsDraft.venue}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, venue: e.target.value })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bangla-display text-base font-bold text-white">
                      খেলার সূচি সম্পাদনা
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        setScheduleDraft((prev) => [
                          ...prev,
                          {
                            id: `day-${Date.now()}`,
                            date: 'নতুন তারিখ',
                            weekday: 'বার',
                            matches: [{ matchNo: 47, time: 'দুপুর ২:০০' }],
                          },
                        ])
                      }
                      className="min-h-[40px] px-3 rounded-xl text-xs font-semibold border border-white/15 bg-white/[0.06] text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      দিন যোগ করুন
                    </button>
                  </div>

                  <div className="space-y-3">
                    {scheduleDraft.map((day, dIdx) => (
                      <div
                        key={day.id}
                        className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5 space-y-3"
                      >
                        <div className="flex flex-wrap gap-2 items-center">
                          <input
                            type="text"
                            value={day.date}
                            placeholder="তারিখ"
                            onChange={(e) => {
                              const next = [...scheduleDraft];
                              next[dIdx] = { ...day, date: e.target.value };
                              setScheduleDraft(next);
                            }}
                            className="flex-1 min-w-[140px] min-h-[42px] rounded-lg bg-white/[0.06] border border-white/15 px-3 text-sm text-white"
                          />
                          <input
                            type="text"
                            value={day.weekday}
                            placeholder="বার"
                            onChange={(e) => {
                              const next = [...scheduleDraft];
                              next[dIdx] = { ...day, weekday: e.target.value };
                              setScheduleDraft(next);
                            }}
                            className="w-32 min-h-[42px] rounded-lg bg-white/[0.06] border border-white/15 px-3 text-sm text-white"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setScheduleDraft((prev) => prev.filter((_, i) => i !== dIdx))
                            }
                            aria-label="দিন মুছুন"
                            className="min-w-[42px] min-h-[42px] grid place-items-center rounded-lg text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="space-y-2">
                          {day.matches.map((slot, sIdx) => (
                            <div key={sIdx} className="flex flex-wrap gap-2 items-center">
                              <select
                                value={slot.matchNo}
                                onChange={(e) => {
                                  const next = [...scheduleDraft];
                                  const slots = [...day.matches];
                                  slots[sIdx] = { ...slot, matchNo: Number(e.target.value) };
                                  next[dIdx] = { ...day, matches: slots };
                                  setScheduleDraft(next);
                                }}
                                className="min-h-[42px] rounded-lg bg-[#0a0f25] border border-white/15 px-3 text-sm text-white"
                              >
                                {MATCH_NUMBERS.map((no) => (
                                  <option key={no} value={no}>
                                    ম্যাচ {toBn(no)}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={slot.time}
                                placeholder="সময়"
                                onChange={(e) => {
                                  const next = [...scheduleDraft];
                                  const slots = [...day.matches];
                                  slots[sIdx] = { ...slot, time: e.target.value };
                                  next[dIdx] = { ...day, matches: slots };
                                  setScheduleDraft(next);
                                }}
                                className="w-32 min-h-[42px] rounded-lg bg-white/[0.06] border border-white/15 px-3 text-sm text-white"
                              />
                              <input
                                type="text"
                                value={slot.venue || ''}
                                placeholder="ভেন্যু (ঐচ্ছিক)"
                                onChange={(e) => {
                                  const next = [...scheduleDraft];
                                  const slots = [...day.matches];
                                  slots[sIdx] = { ...slot, venue: e.target.value || undefined };
                                  next[dIdx] = { ...day, matches: slots };
                                  setScheduleDraft(next);
                                }}
                                className="flex-1 min-w-[140px] min-h-[42px] rounded-lg bg-white/[0.06] border border-white/15 px-3 text-sm text-white"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const next = [...scheduleDraft];
                                  next[dIdx] = {
                                    ...day,
                                    matches: day.matches.filter((_, i) => i !== sIdx),
                                  };
                                  setScheduleDraft(next);
                                }}
                                aria-label="স্লট মুছুন"
                                className="min-w-[42px] min-h-[42px] grid place-items-center rounded-lg text-[#8d97c4] hover:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...scheduleDraft];
                              next[dIdx] = {
                                ...day,
                                matches: [...day.matches, { matchNo: 49, time: 'বিকেল ৩:০০' }],
                              };
                              setScheduleDraft(next);
                            }}
                            className="text-xs text-cyan-300 hover:underline py-1 cursor-pointer"
                          >
                            + ম্যাচ যোগ করুন
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  className="min-h-[46px] px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#b6ff3b] text-[#0a1200] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  তথ্য ও সূচি সেভ করুন
                </button>
              </form>
            </section>
          )}

          {/* TAB 4: SECURITY & RESET */}
          {tab === 'security' && (
            <section className="space-y-6">
              <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-4">
                <h2 className="font-bangla-display text-lg font-bold text-white">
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

              <div className="rounded-2xl bg-[#0e142d]/90 border border-rose-500/25 p-4 sm:p-5 space-y-3">
                <h2 className="font-bangla-display text-lg font-bold text-rose-200">
                  টুর্নামেন্টের সব স্কোর রিসেট
                </h2>
                <p className="text-sm text-[#8d97c4]">
                  এটি করলে ম্যাচ ৩৯ থেকে ৪৯ পর্যন্ত সব স্কোর এবং চ্যাম্পিয়ন তথ্য মুছে যাবে (টিম ও ব্যানার ঠিক থাকবে)।
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleResetAllMatches}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
                      confirmAllReset
                        ? 'bg-rose-500 text-white'
                        : 'border border-rose-400/40 text-rose-200 hover:bg-rose-500/15'
                    }`}
                  >
                    <RotateCcw className="w-4 h-4" />
                    {confirmAllReset ? 'নিশ্চিত? আবার চাপলে সব স্কোর মুছবে' : 'সব স্কোর রিসেট করুন'}
                  </button>
                  {confirmAllReset && (
                    <button
                      type="button"
                      onClick={() => setConfirmAllReset(false)}
                      className="min-h-[44px] px-4 py-2 rounded-xl text-sm text-[#8d97c4] hover:text-white cursor-pointer"
                    >
                      বাতিল
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="অ্যাডমিন নেভিগেশন"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0b1026]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-5 h-16"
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
