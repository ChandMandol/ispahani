import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  RotateCcw,
  Save,
  Trash2,
  Trophy,
  Upload,
  Users,
} from 'lucide-react';
import type {
  DynamicMatchDef,
  DynamicMatchSource,
  DynamicTournamentState,
  TeamInfo,
} from '../types/tournament.ts';
import { getTeamLogoSrc, isValidScore, toBn } from '../utils/bracket.ts';
import {
  getDynamicWinnerIndex,
  resolveDynamicMatchTeams,
} from '../utils/dynamicBracket.ts';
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
  return src.type === 'team' ? `team:${src.teamId}` : `winner:${src.matchNo}`;
}

function decodeDynSource(val: string): DynamicMatchSource {
  if (val.startsWith('winner:')) return { type: 'winner', matchNo: Number(val.slice(7)) };
  return { type: 'team', teamId: val.slice(5) };
}

function DynamicMatchAdminCard({
  def,
  state,
  onSave,
  onSaveMatchup,
  onSaveInfo,
  onDeleteMatch,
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
}) {
  const [teamAId, teamBId] = resolveDynamicMatchTeams(def.matchNo, state.bracket, state.matches);
  const teamA = teamAId ? state.teams[teamAId] : null;
  const teamB = teamBId ? state.teams[teamBId] : null;
  const rec = state.matches[def.matchNo];
  const winnerIdx = getDynamicWinnerIndex(def.matchNo, state.bracket, state.matches);
  const done = Boolean(rec?.done) && winnerIdx !== null;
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
  const canFinalize = validNums && (!isDraw || penWinnerIdx !== null);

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
    <div className="rounded-2xl bg-[#0e142d]/90 border border-white/10 p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3 text-sm">
        <div className="flex items-center gap-2">
          <span className="font-bangla-display font-bold text-[#ffcf4a] tabular-nums">
            ম্যাচ {toBn(def.matchNo)}
          </span>
          <span className="text-white/30">·</span>
          <span className="text-[#8d97c4]">{def.roundLabel}</span>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setEditingInfo((v) => !v)}
            className="px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.05] text-[#8d97c4] hover:text-white cursor-pointer"
          >
            {editingInfo ? 'বন্ধ' : 'সময় ও ভেন্যু'}
          </button>
          <button
            type="button"
            onClick={() => setEditingMatchup((v) => !v)}
            className="px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.05] text-[#8d97c4] hover:text-white cursor-pointer"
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
                : 'অনির্ধারিত'}
          </div>
          <div>
            দল ২:{' '}
            {teamB
              ? teamB.name
              : def.sourceB.type === 'winner'
                ? `বিজয়ী, ম্যাচ ${toBn(def.sourceB.matchNo)}`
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

          {isDraw && (
            <div className="bg-amber-500/10 border border-amber-400/25 rounded-xl p-3 space-y-2">
              <div className="text-xs font-semibold text-amber-200">
                স্কোর সমান — টাইব্রেকার / পেনাল্টি স্কোর দিন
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

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              disabled={busy || !validNums}
              onClick={() => handleAction('live')}
              className="min-h-[42px] flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white disabled:opacity-40 cursor-pointer"
            >
              লাইভ স্কোর সেভ
            </button>
            <button
              type="button"
              disabled={busy || !canFinalize}
              onClick={() => handleAction('final')}
              className="min-h-[42px] flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#b6ff3b] text-[#0a1200] disabled:opacity-40 cursor-pointer"
            >
              ফাইনাল করুন
            </button>
            {done && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction('reopen')}
                className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-medium border border-white/15 bg-white/[0.06] text-white cursor-pointer"
              >
                আবার খুলুন
              </button>
            )}
            {(hasScore || done) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction('reset')}
                className="min-h-[42px] px-3 py-2 rounded-xl text-xs text-rose-300 border border-rose-400/20 hover:bg-rose-500/10 cursor-pointer inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                রিসেট
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function DynamicTeamCard({
  team,
  onUpdate,
  onUploadLogo,
  onRemoveLogo,
}: {
  team: TeamInfo;
  onUpdate: (id: string, patch: { name: string; short: string; hue: number }) => Promise<void>;
  onUploadLogo: (id: string, dataUrl: string) => Promise<void>;
  onRemoveLogo: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(team.name);
  const [short, setShort] = useState(team.short);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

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
  const [newVenueInput, setNewVenueInput] = useState('');

  const bannerRef = useRef<HTMLInputElement>(null);
  const trophyRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);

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
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="min-h-[38px] px-3 rounded-xl border border-white/15 bg-white/[0.05] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              ড্যাশবোর্ড
            </button>
            <div className="min-w-0">
              <div className="font-bangla-display text-sm sm:text-base font-bold text-white truncate">
                {state.title}
              </div>
              <div className="text-[11px] text-[#8d97c4]">{toBn(state.teamCount)} দল</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/t/${state.slug}`;
                navigator.clipboard?.writeText(url).catch(() => {});
                showToast('ok', 'পাবলিক লাইভ লিংক কপি হয়েছে');
              }}
              className="min-h-[38px] px-3.5 rounded-xl border border-white/15 bg-white/[0.06] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-white/10"
            >
              <Copy className="w-3.5 h-3.5 text-cyan-300" />
              লিংক কপি করুন
            </button>
            <button
              type="button"
              onClick={() => onNavigate(`/t/${state.slug}`)}
              className="min-h-[38px] px-3.5 rounded-xl bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              পাবলিক লাইভ ভিউ
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl border border-white/15 bg-[#0b1128] px-4 py-2.5 text-xs font-semibold text-white shadow-xl flex items-center gap-2">
          <CheckCircle2
            className={`w-4 h-4 ${toast.type === 'ok' ? 'text-[#b6ff3b]' : 'text-rose-400'}`}
          />
          {toast.text}
        </div>
      )}

      <main className="max-w-6xl mx-auto px-4 pt-6 space-y-6">
        <div className="flex flex-wrap gap-2">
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
              className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
                tab === key
                  ? 'bg-gradient-to-r from-[#7c5cff] to-[#ff4fa3] text-white'
                  : 'bg-white/[0.06] text-[#8d97c4] hover:text-white border border-white/10'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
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
              />
            ))}
          </div>
        )}

        {tab === 'teams' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sortedTeams.map((team) => (
              <DynamicTeamCard
                key={team.id}
                team={team}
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
              />
            ))}
          </div>
        )}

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
          </div>
        )}
      </main>
    </div>
  );
}
