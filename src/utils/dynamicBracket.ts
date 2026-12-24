import type {
  DynamicMatchDef,
  DynamicMatchSource,
  MatchRecord,
  TeamInfo,
} from '../types/tournament.ts';
import { isValidScore, toBn } from './bracket.ts';

const DEFAULT_HUES = [262, 340, 150, 200, 20, 95, 175, 45, 300, 130, 230, 320, 10, 190, 280, 60];

export function createInitialTeams(teamNames: string[]): Record<string, TeamInfo> {
  const teams: Record<string, TeamInfo> = {};
  teamNames.forEach((rawName, idx) => {
    const id = `t${idx + 1}`;
    const name = rawName.trim() || `দল ${toBn(idx + 1)}`;
    const words = name.split(/\s+/).filter(Boolean);
    const short =
      words.length >= 2
        ? `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase()
        : name.slice(0, 2).toUpperCase();
    teams[id] = {
      id,
      name,
      short: short || `T${idx + 1}`,
      hue: DEFAULT_HUES[idx % DEFAULT_HUES.length],
      logo: null,
    };
  });
  return teams;
}

function getRoundLabel(matchParticipantsCount: number, isPreliminary: boolean): string {
  if (isPreliminary) return 'প্রথম রাউন্ড';
  if (matchParticipantsCount === 2) return 'ফাইনাল';
  if (matchParticipantsCount === 4) return 'সেমিফাইনাল';
  if (matchParticipantsCount === 8) return 'কোয়ার্টার ফাইনাল';
  if (matchParticipantsCount === 16) return 'রাউন্ড অব ১৬';
  return `রাউন্ড অব ${toBn(matchParticipantsCount)}`;
}

/**
 * Generates a single-elimination knockout bracket for any N >= 2 teams.
 * Supports 8, 9, 12, 16, or any custom count with automatic preliminary matches/byes.
 */
export function generateDynamicBracket(teamIds: string[]): DynamicMatchDef[] {
  const n = teamIds.length;
  if (n < 2) return [];

  const defs: DynamicMatchDef[] = [];
  let nextMatchNo = 1;
  let roundIndex = 0;

  let currentSlots: DynamicMatchSource[] = teamIds.map((teamId) => ({
    type: 'team',
    teamId,
  }));

  const pow2 = Math.pow(2, Math.ceil(Math.log2(n)));
  if (pow2 > n) {
    const prelimMatches = n - pow2 / 2;
    const byeCount = n - prelimMatches * 2;
    const byeSlots = currentSlots.slice(0, byeCount);
    const playInSlots = currentSlots.slice(byeCount);

    const prelimWinners: DynamicMatchSource[] = [];
    for (let i = 0; i < playInSlots.length; i += 2) {
      const matchNo = nextMatchNo++;
      defs.push({
        matchNo,
        roundIndex,
        roundLabel: getRoundLabel(n, true),
        sourceA: playInSlots[i],
        sourceB: playInSlots[i + 1],
        nextMatchNo: null,
      });
      prelimWinners.push({ type: 'winner', matchNo });
    }
    currentSlots = [...byeSlots, ...prelimWinners];
    roundIndex++;
  }

  while (currentSlots.length > 1) {
    const roundLabel = getRoundLabel(currentSlots.length, false);
    const nextRoundSlots: DynamicMatchSource[] = [];
    for (let i = 0; i < currentSlots.length; i += 2) {
      const matchNo = nextMatchNo++;
      defs.push({
        matchNo,
        roundIndex,
        roundLabel,
        sourceA: currentSlots[i],
        sourceB: currentSlots[i + 1],
        nextMatchNo: null,
      });
      nextRoundSlots.push({ type: 'winner', matchNo });
    }
    currentSlots = nextRoundSlots;
    roundIndex++;
  }

  // Wire nextMatchNo links
  const parentOf = new Map<number, number>();
  for (const d of defs) {
    if (d.sourceA.type === 'winner') parentOf.set(d.sourceA.matchNo, d.matchNo);
    if (d.sourceB.type === 'winner') parentOf.set(d.sourceB.matchNo, d.matchNo);
  }
  for (const d of defs) {
    d.nextMatchNo = parentOf.get(d.matchNo) ?? null;
  }

  return defs;
}

export function getDynamicWinnerIndex(
  matchNo: number,
  bracket: DynamicMatchDef[],
  matches: Record<number, MatchRecord>,
  visited: Set<number> = new Set()
): 0 | 1 | null {
  const rec = matches[matchNo];
  if (!rec || !rec.done) return null;
  const resolved = resolveDynamicMatchTeams(matchNo, bracket, matches, visited);
  if (!resolved[0] || !resolved[1]) return null;
  if (isValidScore(rec.sa) && isValidScore(rec.sb) && rec.sa !== rec.sb) {
    return rec.sa > rec.sb ? 0 : 1;
  }
  if (isValidScore(rec.pa) && isValidScore(rec.pb) && rec.pa !== rec.pb) {
    return rec.pa > rec.pb ? 0 : 1;
  }
  return rec.w === 0 || rec.w === 1 ? rec.w : null;
}

export function getDynamicWinnerTeamId(
  matchNo: number,
  bracket: DynamicMatchDef[],
  matches: Record<number, MatchRecord>,
  visited: Set<number> = new Set()
): string | null {
  const idx = getDynamicWinnerIndex(matchNo, bracket, matches, visited);
  if (idx === null) return null;
  return resolveDynamicMatchTeams(matchNo, bracket, matches, visited)[idx];
}

export function resolveDynamicMatchTeams(
  matchNo: number,
  bracket: DynamicMatchDef[],
  matches: Record<number, MatchRecord>,
  visited: Set<number> = new Set()
): [string | null, string | null] {
  const def = bracket.find((d) => d.matchNo === matchNo);
  if (!def || visited.has(matchNo)) return [null, null];
  const nextVisited = new Set(visited);
  nextVisited.add(matchNo);

  const resolveSource = (src: DynamicMatchSource): string | null => {
    if (src.type === 'team') return src.teamId;
    return getDynamicWinnerTeamId(src.matchNo, bracket, matches, nextVisited);
  };

  return [resolveSource(def.sourceA), resolveSource(def.sourceB)];
}
