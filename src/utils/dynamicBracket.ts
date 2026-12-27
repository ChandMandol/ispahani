import type {
  DynamicMatchDef,
  DynamicMatchSource,
  DynamicTournamentState,
  GroupConfig,
  MatchEventItem,
  MatchRecord,
  PlayerInfo,
  TeamInfo,
} from '../types/tournament.ts';
import { isValidScore, toBn } from './bracket.ts';
import { resolveGroupRankTeamId } from './groupKnockout.ts';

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
  visited: Set<number> = new Set(),
  groupConfig?: GroupConfig
): 0 | 1 | null {
  const rec = matches[matchNo];
  if (!rec || !rec.done) return null;
  const resolved = resolveDynamicMatchTeams(matchNo, bracket, matches, visited, groupConfig);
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
  visited: Set<number> = new Set(),
  groupConfig?: GroupConfig
): string | null {
  const idx = getDynamicWinnerIndex(matchNo, bracket, matches, visited, groupConfig);
  if (idx === null) return null;
  return resolveDynamicMatchTeams(matchNo, bracket, matches, visited, groupConfig)[idx];
}

export function resolveDynamicMatchTeams(
  matchNo: number,
  bracket: DynamicMatchDef[],
  matches: Record<number, MatchRecord>,
  visited: Set<number> = new Set(),
  groupConfig?: GroupConfig
): [string | null, string | null] {
  const def = bracket.find((d) => d.matchNo === matchNo);
  if (!def || visited.has(matchNo)) return [null, null];
  const nextVisited = new Set(visited);
  nextVisited.add(matchNo);

  const resolveSource = (src: DynamicMatchSource): string | null => {
    if (src.type === 'team') return src.teamId;
    if (src.type === 'group_rank') {
      return resolveGroupRankTeamId(src.groupId, src.rank, bracket, matches, groupConfig);
    }
    return getDynamicWinnerTeamId(src.matchNo, bracket, matches, nextVisited, groupConfig);
  };

  return [resolveSource(def.sourceA), resolveSource(def.sourceB)];
}

export function getMatchElapsedSeconds(rec: MatchRecord | undefined, nowMs: number = Date.now()): number {
  if (!rec) return 0;
  const base = typeof rec.elapsedSeconds === 'number' && Number.isFinite(rec.elapsedSeconds)
    ? Math.max(0, Math.floor(rec.elapsedSeconds))
    : 0;
  if (rec.done) {
    if (base > 0) return base;
    if (typeof rec.endedMinute === 'number' && Number.isFinite(rec.endedMinute)) {
      return Math.max(0, Math.floor(rec.endedMinute) * 60);
    }
    return 0;
  }
  if (rec.paused) {
    return base;
  }
  if (rec.startedAt) {
    const startMs = Date.parse(rec.startedAt);
    if (Number.isFinite(startMs)) {
      return base + Math.max(0, Math.floor((nowMs - startMs) / 1000));
    }
  }
  return base;
}

export function getMatchElapsedMinutes(rec: MatchRecord | undefined, nowMs: number = Date.now()): number {
  if (!rec) return 0;
  if (!rec.startedAt && !rec.elapsedSeconds && !rec.done) return 0;
  const totalSec = getMatchElapsedSeconds(rec, nowMs);
  if (totalSec === 0 && !rec.startedAt) return 0;
  return Math.max(1, Math.floor(totalSec / 60) + 1);
}

export function getMatchElapsedClock(
  rec: MatchRecord | undefined,
  nowMs: number = Date.now(),
  halfMinutes: number = 45,
  etHalfMinutes: number = 15
): string {
  if (!rec || (!rec.startedAt && !rec.elapsedSeconds && !rec.done)) return '';
  if (rec.period === 'HT') return 'হাফটাইম';
  if (rec.period === 'ET_HT') return 'ET হাফটাইম';
  if (rec.period === 'PEN') return 'সময় শেষ · এখন পেনাল্টি';
  if (rec.period === 'FT' && !rec.done) return 'ফুল টাইম (FT)';

  const totalSec = getMatchElapsedSeconds(rec, nowMs);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const ss = String(secs).padStart(2, '0');
  const half = Math.max(5, Math.min(60, Math.floor(halfMinutes || 45)));
  const etHalf = Math.max(5, Math.min(30, Math.floor(etHalfMinutes || 15)));

  const formatExtra = (baseMin: number) => {
    const extraMin = mins - baseMin;
    const extraSec = totalSec - baseMin * 60;
    const exM = String(Math.floor(extraSec / 60)).padStart(2, '0');
    const exS = String(extraSec % 60).padStart(2, '0');
    return toBn(`${baseMin}+${extraMin}' (${exM}:${exS})`);
  };

  const period = rec.period ?? '1H';
  if (!rec.done && period === '1H' && mins >= half) {
    return formatExtra(half);
  }
  if (!rec.done && period === '2H' && mins >= half * 2) {
    return formatExtra(half * 2);
  }
  if (!rec.done && period === 'ET1' && mins >= half * 2 + etHalf) {
    return formatExtra(half * 2 + etHalf);
  }
  if (!rec.done && period === 'ET2' && mins >= half * 2 + etHalf * 2) {
    if (rec.sa === rec.sb) {
      return 'সময় শেষ · এখন পেনাল্টি';
    }
    return `সময় শেষ (${toBn(half * 2 + etHalf * 2)}')`;
  }

  const mm = String(mins).padStart(2, '0');
  return toBn(`${mm}:${ss}`);
}

export interface ComputedPlayerMatchStat {
  player: PlayerInfo;
  status: 'playing' | 'subbed_out' | 'red' | 'bench';
  minutesPlayed: number;
  goals: number;
  yellowCards: number;
  redCards: number;
  subInMinute?: number;
  subOutMinute?: number;
}

export function getTeamMatchPlayerStats(
  team: TeamInfo | null,
  lineupIds: string[] | undefined,
  events: MatchEventItem[] | undefined,
  currentMinute: number
): ComputedPlayerMatchStat[] {
  if (!team || !team.players || team.players.length === 0) return [];
  const starterSet = new Set(
    lineupIds && lineupIds.length > 0
      ? lineupIds
      : team.players.slice(0, 11).map((p) => p.id)
  );
  const teamEvents = (events ?? []).filter((e) => e.teamId === team.id);

  return team.players.map((player) => {
    const isStarter = starterSet.has(player.id);
    const subInEv = teamEvents.find((e) => e.type === 'sub' && e.inPlayerId === player.id);
    const subOutEv = teamEvents.find((e) => e.type === 'sub' && e.playerId === player.id);
    const redEv = teamEvents.find((e) => e.type === 'red' && e.playerId === player.id);
    const goals = teamEvents.filter((e) => e.type === 'goal' && e.playerId === player.id).length;
    const yellowCards = teamEvents.filter(
      (e) => e.type === 'yellow' && e.playerId === player.id
    ).length;
    const redCards = redEv ? 1 : 0;

    let status: ComputedPlayerMatchStat['status'] = 'bench';
    let minutesPlayed = 0;

    if (isStarter || subInEv) {
      const startMin = isStarter ? 0 : (subInEv?.minute ?? 0);
      if (subOutEv) {
        status = 'subbed_out';
        minutesPlayed = Math.max(0, subOutEv.minute - startMin);
      } else if (redEv) {
        status = 'red';
        minutesPlayed = Math.max(0, redEv.minute - startMin);
      } else {
        status = currentMinute > 0 ? 'playing' : isStarter ? 'playing' : 'bench';
        minutesPlayed = Math.max(0, currentMinute - startMin);
      }
    }

    return {
      player,
      status,
      minutesPlayed,
      goals,
      yellowCards,
      redCards,
      subInMinute: subInEv?.minute,
      subOutMinute: subOutEv?.minute,
    };
  });
}

export function getTournamentTopScorers(state: DynamicTournamentState): Array<{
  player: PlayerInfo;
  team: TeamInfo;
  goals: number;
}> {
  const counts = new Map<string, { player: PlayerInfo; team: TeamInfo; goals: number }>();
  for (const rec of Object.values(state.matches)) {
    for (const ev of rec.events ?? []) {
      if (ev.type !== 'goal') continue;
      const team = state.teams[ev.teamId];
      const player = team?.players?.find((p) => p.id === ev.playerId);
      if (!team || !player) continue;
      const key = `${team.id}:${player.id}`;
      const existing = counts.get(key);
      if (existing) {
        existing.goals += 1;
      } else {
        counts.set(key, { player, team, goals: 1 });
      }
    }
  }
  return Array.from(counts.values()).sort((a, b) => b.goals - a.goals);
}

export interface PlayerMatchHistoryItem {
  matchNo: number;
  roundLabel: string;
  opponentName: string;
  scoreText: string;
  statusLabel: string;
  minutesPlayed: number;
  goalMinutes: number[];
  assistMinutes: number[];
  yellowMinutes: number[];
  redMinutes: number[];
  isMotm: boolean;
}

export interface PlayerTournamentHistory {
  player: PlayerInfo;
  team: TeamInfo;
  matchesPlayed: number;
  totalMinutes: number;
  totalGoals: number;
  totalAssists: number;
  totalYellow: number;
  totalRed: number;
  motmCount: number;
  matchHistory: PlayerMatchHistoryItem[];
}

export function getPlayerTournamentHistory(
  state: DynamicTournamentState,
  teamId: string,
  playerId: string,
  nowMs: number = Date.now()
): PlayerTournamentHistory | null {
  const team = state.teams[teamId];
  const player = team?.players?.find((p) => p.id === playerId);
  if (!team || !player) return null;

  const halfMin = state.halfMinutes ?? 45;
  let matchesPlayed = 0;
  let totalMinutes = 0;
  let totalGoals = 0;
  let totalAssists = 0;
  let totalYellow = 0;
  let totalRed = 0;
  let motmCount = 0;
  const matchHistory: PlayerMatchHistoryItem[] = [];

  for (const def of state.bracket) {
    const [teamAId, teamBId] = resolveDynamicMatchTeams(def.matchNo, state.bracket, state.matches);
    if (teamAId !== teamId && teamBId !== teamId) continue;

    const rec = state.matches[def.matchNo];
    if (!rec) continue;

    const isTeamA = teamAId === teamId;
    const oppId = isTeamA ? teamBId : teamAId;
    const opponentName = (oppId && state.teams[oppId]?.name) || 'প্রতিপক্ষ';
    const scoreText =
      isValidScore(rec.sa) && isValidScore(rec.sb)
        ? `${toBn(rec.sa)} - ${toBn(rec.sb)}`
        : 'বনাম';

    const elapsedMin =
      rec.done && typeof rec.endedMinute === 'number'
        ? rec.endedMinute
        : rec.startedAt || (rec.elapsedSeconds ?? 0) > 0
          ? Math.max(1, Math.floor(getMatchElapsedSeconds(rec, nowMs) / 60) + 1)
          : 0;
    const effectiveMin = Math.min(halfMin * 2 + 30, elapsedMin);

    const lineupIds = isTeamA ? rec.lineupA : rec.lineupB;
    const stats = getTeamMatchPlayerStats(team, lineupIds, rec.events, effectiveMin);
    const st = stats.find((s) => s.player.id === playerId);
    if (!st) continue;

    const teamEvents = (rec.events ?? []).filter(
      (e) => e.teamId === teamId && e.playerId === playerId
    );
    const goalMinutes = teamEvents.filter((e) => e.type === 'goal').map((e) => e.minute);
    const assistMinutes = (rec.events ?? [])
      .filter((e) => e.teamId === teamId && e.type === 'goal' && e.assistPlayerId === playerId)
      .map((e) => e.minute);
    const yellowMinutes = teamEvents.filter((e) => e.type === 'yellow').map((e) => e.minute);
    const redMinutes = teamEvents.filter((e) => e.type === 'red').map((e) => e.minute);
    const isMotm = Boolean(rec.motm && rec.motm.teamId === teamId && rec.motm.playerId === playerId);

    const playedInMatch =
      st.status === 'playing' || st.status === 'subbed_out' || st.status === 'red';
    if (playedInMatch && (rec.startedAt || (rec.elapsedSeconds ?? 0) > 0 || rec.done)) {
      matchesPlayed += 1;
    }

    totalMinutes += st.minutesPlayed;
    totalGoals += goalMinutes.length;
    totalAssists += assistMinutes.length;
    totalYellow += yellowMinutes.length;
    totalRed += redMinutes.length;
    if (isMotm) motmCount += 1;

    const statusLabel =
      st.status === 'playing'
        ? st.subInMinute !== undefined
          ? `সাব ইন (${toBn(st.subInMinute)}')`
          : 'শুরুর একাদশ'
        : st.status === 'subbed_out'
          ? `সাব আউট (${toBn(st.subOutMinute ?? 0)}')`
          : st.status === 'red'
            ? 'লাল কার্ড'
            : 'বেঞ্চ';

    matchHistory.push({
      matchNo: def.matchNo,
      roundLabel: def.roundLabel,
      opponentName,
      scoreText,
      statusLabel,
      minutesPlayed: st.minutesPlayed,
      goalMinutes,
      assistMinutes,
      yellowMinutes,
      redMinutes,
      isMotm,
    });
  }

  return {
    player,
    team,
    matchesPlayed,
    totalMinutes,
    totalGoals,
    totalAssists,
    totalYellow,
    totalRed,
    motmCount,
    matchHistory,
  };
}
