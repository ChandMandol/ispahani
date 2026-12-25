export type PlayerPosition =
  | 'GK'
  | 'LB'
  | 'CB'
  | 'RB'
  | 'CDM'
  | 'CM'
  | 'CAM'
  | 'LW'
  | 'ST'
  | 'RW'
  | 'DEF'
  | 'MID'
  | 'FWD';

export interface PlayerInfo {
  id: string;
  name: string;
  jerseyNo: number;
  position?: PlayerPosition;
}

export interface TeamInfo {
  id: string;
  name: string;
  short: string;
  hue: number;
  logo: string | null;
  players?: PlayerInfo[];
}

export interface MatchEventItem {
  id: string;
  type: 'goal' | 'yellow' | 'red' | 'sub';
  teamId: string;
  minute: number;
  playerId: string;
  assistPlayerId?: string;
  inPlayerId?: string;
}

export interface MatchRecord {
  sa: number | null;
  sb: number | null;
  pa?: number | null;
  pb?: number | null;
  done: boolean;
  w: 0 | 1 | null;
  startedAt?: string | null;
  endedMinute?: number | null;
  paused?: boolean;
  elapsedSeconds?: number;
  period?: '1H' | 'HT' | '2H' | 'ET1' | 'ET_HT' | 'ET2' | 'PEN' | 'FT';
  motm?: { teamId: string; playerId: string } | null;
  lineupA?: string[];
  lineupB?: string[];
  events?: MatchEventItem[];
}

export interface ScheduleSlot {
  matchNo: number;
  time: string;
  venue?: string;
  stage?: string;
}

export interface ScheduleDay {
  id: string;
  date: string;
  weekday: string;
  matches: ScheduleSlot[];
}

export interface TournamentSettings {
  titleLine1: string;
  titleLine2: string;
  subtitle: string;
  venue: string;
}

export type MatchSource = string | { w: number };

export interface PublicTournamentState {
  settings: TournamentSettings;
  teams: Record<string, TeamInfo>;
  matches: Record<number, MatchRecord>;
  matchDefs?: Record<number, [MatchSource, MatchSource]>;
  schedule: ScheduleDay[];
  bannerId: string | null;
  trophyId: string | null;
  logoId: string | null;
  updatedAt: string;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  authenticated: boolean;
  envManaged: boolean;
  envRequired?: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  needsPasswordSetup?: boolean;
}

export type TournamentFormat = 'knockout' | 'group_knockout';

export interface GroupDef {
  id: string;
  name: string;
  teamIds: string[];
}

export interface GroupConfig {
  groupCount: number;
  qualifiersPerGroup: number;
  legsPerMatchup: 1 | 2;
  winPoints: number;
  drawPoints: number;
  lossPoints: number;
  groups: GroupDef[];
}

export type DynamicMatchSource =
  | { type: 'team'; teamId: string }
  | { type: 'winner'; matchNo: number }
  | { type: 'group_rank'; groupId: string; rank: number };

export interface DynamicMatchDef {
  matchNo: number;
  roundIndex: number;
  roundLabel: string;
  sourceA: DynamicMatchSource;
  sourceB: DynamicMatchSource;
  nextMatchNo: number | null;
  stage?: 'group' | 'knockout';
  groupId?: string;
  matchday?: number;
  date?: string;
  time?: string;
  venue?: string;
}

export interface LiveMatchPreview {
  matchNo: number;
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  startedAt?: string | null;
  paused?: boolean;
  elapsedSeconds?: number;
  halfMinutes?: number;
}

export interface DynamicTournamentSummary {
  id: string;
  slug: string;
  ownerId: string;
  ownerName: string;
  format?: TournamentFormat;
  title: string;
  subtitle: string;
  venue: string;
  venues?: string[];
  halfMinutes?: number;
  etHalfMinutes?: number;
  teamCount: number;
  liveMatches?: LiveMatchPreview[];
  createdAt: string;
  updatedAt: string;
}

export interface DynamicTournamentState {
  id: string;
  slug: string;
  ownerId: string;
  ownerName: string;
  moderators?: UserProfile[];
  format?: TournamentFormat;
  groupConfig?: GroupConfig;
  title: string;
  subtitle: string;
  venue: string;
  venues?: string[];
  halfMinutes?: number;
  etHalfMinutes?: number;
  teamCount: number;
  teams: Record<string, TeamInfo>;
  matches: Record<number, MatchRecord>;
  bracket: DynamicMatchDef[];
  schedule: ScheduleDay[];
  bannerDataUrl: string | null;
  trophyDataUrl: string | null;
  logoDataUrl: string | null;
  updatedAt: string;
}
