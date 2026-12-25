import type {
  DynamicMatchDef,
  DynamicMatchSource,
  GroupConfig,
  GroupDef,
  MatchRecord,
} from '../types/tournament.ts';
import { isValidScore, toBn } from './bracket.ts';

const GROUP_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function buildDefaultGroups(teamIds: string[], groupCount: number): GroupDef[] {
  const count = Math.max(2, Math.min(8, Math.floor(groupCount)));
  const groups: GroupDef[] = Array.from({ length: count }, (_, idx) => ({
    id: `g${idx + 1}`,
    name: `গ্রুপ ${GROUP_LETTERS[idx] ?? String(idx + 1)}`,
    teamIds: [],
  }));
  teamIds.forEach((teamId, idx) => {
    groups[idx % count].teamIds.push(teamId);
  });
  return groups;
}

function generateRoundRobinPairings(
  teamIds: string[],
  legs: 1 | 2
): Array<{ teamA: string; teamB: string; matchday: number }> {
  if (teamIds.length < 2) return [];
  const list: Array<string | null> = [...teamIds];
  if (list.length % 2 === 1) list.push(null);

  const n = list.length;
  const totalRounds = n - 1;
  const half = n / 2;
  const firstLeg: Array<{ teamA: string; teamB: string; matchday: number }> = [];

  const arr = [...list];
  for (let round = 0; round < totalRounds; round++) {
    for (let i = 0; i < half; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a && b) {
        firstLeg.push({
          teamA: round % 2 === 0 ? a : b,
          teamB: round % 2 === 0 ? b : a,
          matchday: round + 1,
        });
      }
    }
    const last = arr.pop()!;
    arr.splice(1, 0, last);
  }

  if (legs === 1) return firstLeg;
  const secondLeg = firstLeg.map((m) => ({
    teamA: m.teamB,
    teamB: m.teamA,
    matchday: m.matchday + totalRounds,
  }));
  return [...firstLeg, ...secondLeg];
}

function getKnockoutRoundLabel(participantsCount: number): string {
  if (participantsCount === 2) return 'ফাইনাল';
  if (participantsCount === 4) return 'সেমিফাইনাল';
  if (participantsCount === 8) return 'কোয়ার্টার ফাইনাল';
  if (participantsCount === 16) return 'রাউন্ড অব ১৬';
  return `রাউন্ড অব ${toBn(participantsCount)}`;
}

function buildCrossSeededSlots(groups: GroupDef[], qualifiersPerGroup: number): DynamicMatchSource[] {
  const total = groups.length * qualifiersPerGroup;
  const pow2 = total >= 2 ? Math.pow(2, Math.ceil(Math.log2(total))) : total;
  const slots: DynamicMatchSource[] = [];

  if (qualifiersPerGroup === 1) {
    for (const g of groups) {
      slots.push({ type: 'group_rank', groupId: g.id, rank: 1 });
    }
    return slots;
  }

  // When total is not a power of 2, place group winners (rank 1) first so they get direct byes,
  // and cross-pair remaining qualifiers across different groups for the play-off round.
  if (pow2 > total) {
    for (let r = 1; r <= qualifiersPerGroup; r++) {
      const orderedGroups = r % 2 === 1 ? groups : [...groups].reverse();
      for (const g of orderedGroups) {
        slots.push({ type: 'group_rank', groupId: g.id, rank: r });
      }
    }
    return slots;
  }

  if (groups.length >= 2 && groups.length % 2 === 0) {
    for (let i = 0; i < groups.length; i += 2) {
      const gA = groups[i];
      const gB = groups[i + 1];
      for (let r = 1; r <= qualifiersPerGroup; r++) {
        const oppRank = qualifiersPerGroup - r + 1;
        slots.push({ type: 'group_rank', groupId: gA.id, rank: r });
        slots.push({ type: 'group_rank', groupId: gB.id, rank: oppRank });
      }
    }
    return slots;
  }

  for (let r = 1; r <= qualifiersPerGroup; r++) {
    for (const g of groups) {
      slots.push({ type: 'group_rank', groupId: g.id, rank: r });
    }
  }
  return slots;
}

export function generateGroupKnockoutBracket(config: GroupConfig): DynamicMatchDef[] {
  const defs: DynamicMatchDef[] = [];
  let nextMatchNo = 1;

  // 1. Group stage matches
  for (const group of config.groups) {
    const pairings = generateRoundRobinPairings(group.teamIds, config.legsPerMatchup);
    for (const p of pairings) {
      defs.push({
        matchNo: nextMatchNo++,
        roundIndex: 0,
        roundLabel: `${group.name} · রাউন্ড ${toBn(p.matchday)}`,
        sourceA: { type: 'team', teamId: p.teamA },
        sourceB: { type: 'team', teamId: p.teamB },
        nextMatchNo: null,
        stage: 'group',
        groupId: group.id,
        matchday: p.matchday,
      });
    }
  }

  // 2. Knockout stage matches from qualified group ranks
  let currentSlots = buildCrossSeededSlots(config.groups, config.qualifiersPerGroup);
  let roundIndex = 1;

  // Support non-power-of-2 qualified counts (e.g. 3 groups x 2 = 6 teams -> 2 prelims + 2 byes)
  const qCount = currentSlots.length;
  const pow2 = qCount >= 2 ? Math.pow(2, Math.ceil(Math.log2(qCount))) : qCount;
  if (qCount >= 3 && pow2 > qCount) {
    const prelimMatches = qCount - pow2 / 2;
    const byeCount = qCount - prelimMatches * 2;
    const byeSlots = currentSlots.slice(0, byeCount);
    const playInSlots = currentSlots.slice(byeCount);

    const prelimWinners: DynamicMatchSource[] = [];
    for (let i = 0; i < playInSlots.length; i += 2) {
      const matchNo = nextMatchNo++;
      defs.push({
        matchNo,
        roundIndex,
        roundLabel: 'নকআউট প্লে-অফ',
        sourceA: playInSlots[i],
        sourceB: playInSlots[i + 1],
        nextMatchNo: null,
        stage: 'knockout',
      });
      prelimWinners.push({ type: 'winner', matchNo });
    }
    currentSlots = [...byeSlots, ...prelimWinners];
    roundIndex++;
  }

  while (currentSlots.length > 1) {
    const roundLabel = getKnockoutRoundLabel(currentSlots.length);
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
        stage: 'knockout',
      });
      nextRoundSlots.push({ type: 'winner', matchNo });
    }
    currentSlots = nextRoundSlots;
    roundIndex++;
  }

  // Wire nextMatchNo links for knockout stage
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

export interface GroupStandingRow {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  form: Array<'W' | 'D' | 'L'>;
  rank: number;
}

export function isGroupStageComplete(
  groupId: string,
  bracket: DynamicMatchDef[],
  matches: Record<number, MatchRecord>
): boolean {
  const groupMatches = bracket.filter((d) => d.stage === 'group' && d.groupId === groupId);
  if (groupMatches.length === 0) return false;
  return groupMatches.every((d) => Boolean(matches[d.matchNo]?.done));
}

export function computeGroupStandings(
  group: GroupDef,
  bracket: DynamicMatchDef[],
  matches: Record<number, MatchRecord>,
  config: Pick<GroupConfig, 'winPoints' | 'drawPoints' | 'lossPoints'>
): GroupStandingRow[] {
  const map = new Map<string, GroupStandingRow>();
  for (const tid of group.teamIds) {
    map.set(tid, {
      teamId: tid,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      gf: 0,
      ga: 0,
      gd: 0,
      points: 0,
      form: [],
      rank: 0,
    });
  }

  const groupMatches = bracket.filter((d) => d.stage === 'group' && d.groupId === group.id);
  const h2hPoints = new Map<string, number>();

  for (const def of groupMatches) {
    const rec = matches[def.matchNo];
    if (!rec?.done || !isValidScore(rec.sa) || !isValidScore(rec.sb)) continue;
    if (def.sourceA.type !== 'team' || def.sourceB.type !== 'team') continue;
    const rowA = map.get(def.sourceA.teamId);
    const rowB = map.get(def.sourceB.teamId);
    if (!rowA || !rowB) continue;

    rowA.played += 1;
    rowB.played += 1;
    rowA.gf += rec.sa;
    rowA.ga += rec.sb;
    rowB.gf += rec.sb;
    rowB.ga += rec.sa;

    if (rec.sa > rec.sb) {
      rowA.won += 1;
      rowB.lost += 1;
      rowA.points += config.winPoints;
      rowB.points += config.lossPoints;
      rowA.form.push('W');
      rowB.form.push('L');
      h2hPoints.set(`${rowA.teamId}:${rowB.teamId}`, (h2hPoints.get(`${rowA.teamId}:${rowB.teamId}`) ?? 0) + 3);
    } else if (rec.sb > rec.sa) {
      rowB.won += 1;
      rowA.lost += 1;
      rowB.points += config.winPoints;
      rowA.points += config.lossPoints;
      rowB.form.push('W');
      rowA.form.push('L');
      h2hPoints.set(`${rowB.teamId}:${rowA.teamId}`, (h2hPoints.get(`${rowB.teamId}:${rowA.teamId}`) ?? 0) + 3);
    } else {
      rowA.drawn += 1;
      rowB.drawn += 1;
      rowA.points += config.drawPoints;
      rowB.points += config.drawPoints;
      rowA.form.push('D');
      rowB.form.push('D');
      h2hPoints.set(`${rowA.teamId}:${rowB.teamId}`, (h2hPoints.get(`${rowA.teamId}:${rowB.teamId}`) ?? 0) + 1);
      h2hPoints.set(`${rowB.teamId}:${rowA.teamId}`, (h2hPoints.get(`${rowB.teamId}:${rowA.teamId}`) ?? 0) + 1);
    }
  }

  const rows = Array.from(map.values()).map((r) => ({
    ...r,
    gd: r.gf - r.ga,
    form: r.form.slice(-5),
  }));

  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.gd !== a.gd) return b.gd - a.gd;
    if (b.gf !== a.gf) return b.gf - a.gf;
    const h2hA = h2hPoints.get(`${a.teamId}:${b.teamId}`) ?? 0;
    const h2hB = h2hPoints.get(`${b.teamId}:${a.teamId}`) ?? 0;
    if (h2hB !== h2hA) return h2hB - h2hA;
    return a.teamId.localeCompare(b.teamId);
  });

  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });
  return rows;
}

export function resolveGroupRankTeamId(
  groupId: string,
  rank: number,
  bracket: DynamicMatchDef[],
  matches: Record<number, MatchRecord>,
  groupConfig?: GroupConfig
): string | null {
  if (!groupConfig) return null;
  const group = groupConfig.groups.find((g) => g.id === groupId);
  if (!group) return null;
  if (!isGroupStageComplete(groupId, bracket, matches)) return null;
  const standings = computeGroupStandings(group, bracket, matches, groupConfig);
  return standings[rank - 1]?.teamId ?? null;
}

export function describeGroupRankSource(
  groupId: string,
  rank: number,
  groupConfig?: GroupConfig
): string {
  const groupName = groupConfig?.groups.find((g) => g.id === groupId)?.name ?? groupId;
  const ord =
    rank === 1 ? '১ম' : rank === 2 ? '২য়' : rank === 3 ? '৩য়' : rank === 4 ? '৪র্থ' : `${toBn(rank)}ম`;
  return `${groupName} (${ord})`;
}
