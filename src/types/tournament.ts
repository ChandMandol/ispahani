export interface TeamInfo {
  id: string;
  name: string;
  short: string;
  hue: number;
  logo: string | null;
}

export interface MatchRecord {
  sa: number | null;
  sb: number | null;
  pa?: number | null;
  pb?: number | null;
  done: boolean;
  w: 0 | 1 | null;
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

export interface PublicTournamentState {
  settings: TournamentSettings;
  teams: Record<string, TeamInfo>;
  matches: Record<number, MatchRecord>;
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
