import crypto from 'node:crypto';
import type {
  DynamicMatchSource,
  DynamicTournamentState,
  DynamicTournamentSummary,
  GroupConfig,
  LiveMatchPreview,
  MatchEventItem,
  MatchRecord,
  PlayerPosition,
  ScheduleDay,
  TournamentFormat,
  UserProfile,
} from '../src/types/tournament.ts';
import {
  createInitialTeams,
  generateDynamicBracket,
  getDynamicWinnerTeamId,
  getMatchElapsedSeconds,
  resolveDynamicMatchTeams,
} from '../src/utils/dynamicBracket.ts';
import {
  buildDefaultGroups,
  generateGroupKnockoutBracket,
} from '../src/utils/groupKnockout.ts';
import { ensureDbSchema, getDbPool, isDatabaseConfigured } from './db.ts';
import {
  SESSION_SECRET,
  TOKEN_TTL_MS,
  hashPassword,
  validateImageDataUrl,
  verifyScrypt,
} from './store.ts';

interface UserTokenPayload {
  sub: 'user';
  uid: string;
  name: string;
  email: string;
  nps?: boolean;
  exp: number;
}

export function issueUserToken(user: UserProfile): string {
  const payload: UserTokenPayload = {
    sub: 'user',
    uid: user.id,
    name: user.name,
    email: user.email,
    ...(user.needsPasswordSetup ? { nps: true } : {}),
    exp: Date.now() + TOKEN_TTL_MS * 14, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyUserToken(token: string | undefined): UserProfile | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as UserTokenPayload;
    if (
      payload.sub !== 'user' ||
      typeof payload.uid !== 'string' ||
      typeof payload.name !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    return {
      id: payload.uid,
      name: payload.name,
      email: payload.email,
      ...(payload.nps ? { needsPasswordSetup: true } : {}),
    };
  } catch {
    return null;
  }
}

export async function verifyActiveUserToken(
  token: string | undefined
): Promise<UserProfile | null> {
  const parsed = verifyUserToken(token);
  if (!parsed) return null;
  if (!isDatabaseConfigured()) return parsed;
  try {
    await ensureDbSchema();
    const db = getDbPool();
    const { rows } = await db.query<{
      id: string;
      name: string;
      email: string;
      password_set: boolean;
    }>('SELECT id, name, email, password_set FROM users WHERE id = $1', [parsed.id]);
    if (!rows[0]) return null;
    return {
      id: rows[0].id,
      name: rows[0].name,
      email: rows[0].email,
      ...(rows[0].password_set === false ? { needsPasswordSetup: true } : {}),
    };
  } catch {
    return null;
  }
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ ok: true; user: UserProfile; token: string } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, error: 'DATABASE_URL কনফিগার করা নেই।' };
  }
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (name.length < 2 || name.length > 60) {
    return { ok: false, error: 'নাম ২ থেকে ৬০ অক্ষরের মধ্যে হতে হবে।' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'সঠিক ইমেইল ঠিকানা দিন।' };
  }
  if (password.length < 6 || password.length > 128) {
    return { ok: false, error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }

  await ensureDbSchema();
  const db = getDbPool();
  const existing = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    return { ok: false, error: 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে।' };
  }

  const user: UserProfile = {
    id: crypto.randomUUID(),
    name,
    email,
  };
  const passwordHash = hashPassword(password);
  await db.query(
    'INSERT INTO users (id, name, email, password_hash) VALUES ($1, $2, $3, $4)',
    [user.id, user.name, user.email, passwordHash]
  );

  return { ok: true, user, token: issueUserToken(user) };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<{ ok: true; user: UserProfile; token: string } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, error: 'DATABASE_URL কনফিগার করা নেই।' };
  }
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  if (!email || !password) {
    return { ok: false, error: 'ইমেইল এবং পাসওয়ার্ড দিন।' };
  }

  await ensureDbSchema();
  const db = getDbPool();
  const { rows } = await db.query<{
    id: string;
    name: string;
    email: string;
    password_hash: string;
  }>('SELECT id, name, email, password_hash FROM users WHERE email = $1', [email]);

  if (rows.length === 0) {
    return { ok: false, error: 'ইমেইল অথবা পাসওয়ার্ড ভুল।' };
  }
  const row = rows[0];
  if (!verifyScrypt(password, row.password_hash)) {
    return { ok: false, error: 'ইমেইল অথবা পাসওয়ার্ড ভুল।' };
  }

  const user: UserProfile = { id: row.id, name: row.name, email: row.email };
  return { ok: true, user, token: issueUserToken(user) };
}

function makeSlug(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const rand = crypto.randomBytes(3).toString('hex');
  return ascii ? `${ascii}-${rand}` : `cup-${rand}`;
}

export async function createDynamicTournament(
  user: UserProfile,
  input: {
    title: string;
    subtitle?: string;
    venue?: string;
    teamCount: number;
    teamNames?: string[];
    teamGroupIndices?: number[];
    format?: TournamentFormat;
    groupCount?: number;
    qualifiersPerGroup?: number;
    legsPerMatchup?: 1 | 2;
    winPoints?: number;
    drawPoints?: number;
    lossPoints?: number;
  }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, error: 'DATABASE_URL কনফিগার করা নেই।' };
  }
  const title = input.title.trim();
  if (title.length < 2 || title.length > 100) {
    return { ok: false, error: 'টুর্নামেন্টের নাম ২ থেকে ১০০ অক্ষরের মধ্যে হতে হবে।' };
  }
  const format: TournamentFormat =
    input.format === 'group_knockout' ? 'group_knockout' : 'knockout';
  const teamCount = Math.floor(Number(input.teamCount));

  let groupConfig: GroupConfig | undefined;
  if (format === 'group_knockout') {
    if (!Number.isFinite(teamCount) || teamCount < 4 || teamCount > 32) {
      return { ok: false, error: 'গ্রুপ + নকআউটে দলের সংখ্যা ৪ থেকে ৩২-এর মধ্যে হতে হবে।' };
    }
    const groupCount = Math.floor(Number(input.groupCount) || 2);
    if (groupCount < 2 || groupCount > 8 || teamCount < groupCount * 2) {
      return { ok: false, error: 'প্রতি গ্রুপে কমপক্ষে ২টি করে দল থাকতে হবে।' };
    }
    const qualifiersPerGroup = Math.floor(Number(input.qualifiersPerGroup) || 2);
    const minGroupSize = Math.floor(teamCount / groupCount);
    if (qualifiersPerGroup < 1 || qualifiersPerGroup > minGroupSize) {
      return { ok: false, error: 'প্রতি গ্রুপ থেকে উত্তীর্ণ দলের সংখ্যা সঠিক নয়।' };
    }
    const totalQualified = groupCount * qualifiersPerGroup;
    if (![2, 4, 8, 16, 32].includes(totalQualified)) {
      return {
        ok: false,
        error: 'নকআউট পর্বে মোট উত্তীর্ণ দল ২, ৪, ৮, ১৬ অথবা ৩২ হতে হবে।',
      };
    }
    const legsPerMatchup: 1 | 2 = input.legsPerMatchup === 2 ? 2 : 1;
    const winPoints = Math.max(1, Math.min(10, Math.floor(Number(input.winPoints ?? 3))));
    const drawPoints = Math.max(0, Math.min(5, Math.floor(Number(input.drawPoints ?? 1))));
    const lossPoints = Math.max(0, Math.min(5, Math.floor(Number(input.lossPoints ?? 0))));

    const names: string[] = [];
    for (let i = 0; i < teamCount; i++) {
      const raw = Array.isArray(input.teamNames) ? input.teamNames[i] : '';
      names.push(typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 80) : `দল ${i + 1}`);
    }
    const teams = createInitialTeams(names);
    const teamIds = Object.keys(teams);
    let groups = buildDefaultGroups(teamIds, groupCount);
    if (
      Array.isArray(input.teamGroupIndices) &&
      input.teamGroupIndices.length === teamCount
    ) {
      const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      const customGroups = Array.from({ length: groupCount }, (_, idx) => ({
        id: `g${idx + 1}`,
        name: `গ্রুপ ${LETTERS[idx] ?? String(idx + 1)}`,
        teamIds: [] as string[],
      }));
      for (let i = 0; i < teamCount; i++) {
        const gIdx = Math.floor(Number(input.teamGroupIndices[i]));
        if (!Number.isFinite(gIdx) || gIdx < 0 || gIdx >= groupCount) {
          return { ok: false, error: 'দলের গ্রুপ নির্বাচন সঠিক নয়।' };
        }
        customGroups[gIdx].teamIds.push(teamIds[i]);
      }
      const minRequired = Math.max(2, qualifiersPerGroup);
      if (customGroups.some((g) => g.teamIds.length < minRequired)) {
        return {
          ok: false,
          error: `প্রতিটি গ্রুপে কমপক্ষে ${minRequired}টি করে দল রাখতে হবে।`,
        };
      }
      groups = customGroups;
    }
    groupConfig = {
      groupCount,
      qualifiersPerGroup,
      legsPerMatchup,
      winPoints,
      drawPoints,
      lossPoints,
      groups,
    };
    const bracket = generateGroupKnockoutBracket(groupConfig);
    const id = crypto.randomUUID();
    const slug = makeSlug(title);
    const now = new Date().toISOString();

    const state: DynamicTournamentState = {
      id,
      slug,
      ownerId: user.id,
      ownerName: user.name,
      format: 'group_knockout',
      groupConfig,
      title,
      subtitle:
        (input.subtitle || '').trim().slice(0, 120) ||
        `${teamCount} দল · ${groupCount} গ্রুপ ও নকআউট`,
      venue: (input.venue || '').trim().slice(0, 120) || 'নির্ধারিত ভেন্যু',
      venues: (input.venue || '').trim()
        ? [(input.venue || '').trim().slice(0, 120)]
        : ['নির্ধারিত ভেন্যু'],
      halfMinutes: 45,
      etHalfMinutes: 15,
      teamCount,
      teams,
      matches: {},
      bracket,
      schedule: [],
      bannerDataUrl: null,
      trophyDataUrl: null,
      logoDataUrl: null,
      updatedAt: now,
    };

    await ensureDbSchema();
    const db = getDbPool();
    await db.query(
      `INSERT INTO tournaments (id, slug, owner_id, title, subtitle, venue, team_count, state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        state.id,
        state.slug,
        state.ownerId,
        state.title,
        state.subtitle,
        state.venue,
        state.teamCount,
        JSON.stringify(state),
      ]
    );
    return { ok: true, tournament: state };
  }

  if (teamCount !== 4 && teamCount !== 8 && teamCount !== 16 && teamCount !== 32) {
    return { ok: false, error: 'দলের সংখ্যা কেবল ৪, ৮, ১৬ অথবা ৩২ হতে পারবে।' };
  }

  const names: string[] = [];
  for (let i = 0; i < teamCount; i++) {
    const raw = Array.isArray(input.teamNames) ? input.teamNames[i] : '';
    names.push(typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 80) : `দল ${i + 1}`);
  }

  const teams = createInitialTeams(names);
  const teamIds = Object.keys(teams);
  const bracket = generateDynamicBracket(teamIds);
  const id = crypto.randomUUID();
  const slug = makeSlug(title);
  const now = new Date().toISOString();

  const state: DynamicTournamentState = {
    id,
    slug,
    ownerId: user.id,
    ownerName: user.name,
    title,
    subtitle: (input.subtitle || '').trim().slice(0, 120) || `${teamCount} দলের নকআউট টুর্নামেন্ট`,
    venue: (input.venue || '').trim().slice(0, 120) || 'নির্ধারিত ভেন্যু',
    venues: (input.venue || '').trim() ? [(input.venue || '').trim().slice(0, 120)] : ['নির্ধারিত ভেন্যু'],
    halfMinutes: 45,
    etHalfMinutes: 15,
    teamCount,
    teams,
    matches: {},
    bracket,
    schedule: [],
    bannerDataUrl: null,
    trophyDataUrl: null,
    logoDataUrl: null,
    updatedAt: now,
  };

  await ensureDbSchema();
  const db = getDbPool();
  await db.query(
    `INSERT INTO tournaments (id, slug, owner_id, title, subtitle, venue, team_count, state)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      state.id,
      state.slug,
      state.ownerId,
      state.title,
      state.subtitle,
      state.venue,
      state.teamCount,
      JSON.stringify(state),
    ]
  );

  return { ok: true, tournament: state };
}

export async function listTournaments(ownerId?: string): Promise<DynamicTournamentSummary[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureDbSchema();
  const db = getDbPool();
  const query = ownerId
    ? `SELECT t.id, t.slug, t.owner_id, u.name AS owner_name, t.title, t.subtitle, t.venue, t.team_count, t.state, t.created_at, t.updated_at
       FROM tournaments t JOIN users u ON u.id = t.owner_id
       WHERE (t.owner_id = $1 OR t.state->'moderators' @> jsonb_build_array(jsonb_build_object('id', $1::text)))
       ORDER BY t.updated_at DESC LIMIT 50`
    : `SELECT t.id, t.slug, t.owner_id, u.name AS owner_name, t.title, t.subtitle, t.venue, t.team_count, t.state, t.created_at, t.updated_at
       FROM tournaments t JOIN users u ON u.id = t.owner_id
       ORDER BY t.updated_at DESC LIMIT 30`;
  const { rows } = await db.query<{
    id: string;
    slug: string;
    owner_id: string;
    owner_name: string;
    title: string;
    subtitle: string;
    venue: string;
    team_count: number;
    state: DynamicTournamentState;
    created_at: Date;
    updated_at: Date;
  }>(query, ownerId ? [ownerId] : []);

  return rows.map((r) => {
    const liveMatches: LiveMatchPreview[] = [];
    const st = r.state;
    if (st && st.matches && st.bracket) {
      for (const def of st.bracket) {
        const rec = st.matches[def.matchNo];
        if (!rec || rec.done) continue;
        const hasScore = typeof rec.sa === 'number' && typeof rec.sb === 'number';
        if (!rec.startedAt && !rec.elapsedSeconds && !hasScore) continue;
        const [teamAId, teamBId] = resolveDynamicMatchTeams(
          def.matchNo,
          st.bracket,
          st.matches,
          new Set(),
          st.groupConfig
        );
        liveMatches.push({
          matchNo: def.matchNo,
          teamAName: (teamAId && st.teams?.[teamAId]?.name) || 'দল ১',
          teamBName: (teamBId && st.teams?.[teamBId]?.name) || 'দল ২',
          scoreA: rec.sa ?? 0,
          scoreB: rec.sb ?? 0,
          startedAt: rec.startedAt ?? null,
          paused: rec.paused ?? false,
          elapsedSeconds: rec.elapsedSeconds ?? 0,
          halfMinutes: st.halfMinutes ?? 45,
        });
      }
    }

    return {
      id: r.id,
      slug: r.slug,
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      format: st?.format ?? 'knockout',
      title: r.title,
      subtitle: r.subtitle,
      venue: r.venue,
      teamCount: r.team_count,
      liveMatches,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  });
}

export async function getDynamicTournamentBySlug(
  slug: string
): Promise<DynamicTournamentState | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureDbSchema();
  const db = getDbPool();
  const { rows } = await db.query<{ state: DynamicTournamentState }>(
    'SELECT state FROM tournaments WHERE slug = $1',
    [slug]
  );
  return rows[0]?.state ?? null;
}

async function saveDynamicTournament(
  state: DynamicTournamentState
): Promise<DynamicTournamentState> {
  state.updatedAt = new Date().toISOString();
  const db = getDbPool();
  await db.query(
    `UPDATE tournaments
     SET title = $2, subtitle = $3, venue = $4, state = $5::jsonb, updated_at = NOW()
     WHERE id = $1`,
    [state.id, state.title, state.subtitle, state.venue, JSON.stringify(state)]
  );
  return state;
}

export function canManageTournament(state: DynamicTournamentState, userId: string): boolean {
  if (state.ownerId === userId) return true;
  return (state.moderators ?? []).some((m) => m.id === userId);
}

export async function updateDynamicMatch(
  slug: string,
  userId: string,
  matchNo: number,
  record: MatchRecord | null
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const def = state.bracket.find((b) => b.matchNo === matchNo);
  if (!def) return { ok: false, error: 'অবৈধ ম্যাচ নম্বর।' };

  const beforeWinner = getDynamicWinnerTeamId(
    matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );

  if (record === null) {
    delete state.matches[matchNo];
  } else {
    const resolved = resolveDynamicMatchTeams(
      matchNo,
      state.bracket,
      state.matches,
      new Set(),
      state.groupConfig
    );
    if (!resolved[0] || !resolved[1]) {
      return { ok: false, error: 'এই ম্যাচের দুই দল এখনো নির্ধারিত হয়নি।' };
    }
    const sa = record.sa === null ? null : Math.max(0, Math.min(99, Math.floor(record.sa)));
    const sb = record.sb === null ? null : Math.max(0, Math.min(99, Math.floor(record.sb)));
    if (sa === null || sb === null) {
      return { ok: false, error: 'উভয় দলের স্কোর প্রদান করুন।' };
    }
    const pa =
      typeof record.pa === 'number' && Number.isFinite(record.pa)
        ? Math.max(0, Math.min(99, Math.floor(record.pa)))
        : null;
    const pb =
      typeof record.pb === 'number' && Number.isFinite(record.pb)
        ? Math.max(0, Math.min(99, Math.floor(record.pb)))
        : null;
    const done = Boolean(record.done);
    let w: 0 | 1 | null = record.w === 0 || record.w === 1 ? record.w : null;

    const isGroupMatch = def.stage === 'group';
    if (sa === sb && !isGroupMatch) {
      if (pa !== null && pb !== null) {
        if (done && pa === pb) {
          return { ok: false, error: 'টাইব্রেকার স্কোর সমান হতে পারবে না।' };
        }
        w = pa > pb ? 0 : pb > pa ? 1 : null;
      } else if (done && w === null) {
        return { ok: false, error: 'স্কোর সমান হলে উভয় দলের টাইব্রেকার স্কোর দিন।' };
      }
    }

    const prevRec = state.matches[matchNo];
    const finalSeconds = done
      ? getMatchElapsedSeconds(prevRec)
      : prevRec?.elapsedSeconds ?? 0;
    const endedMinute = done ? Math.max(1, Math.floor(finalSeconds / 60) + 1) : null;

    state.matches[matchNo] = {
      sa,
      sb,
      pa: sa === sb && !isGroupMatch ? pa : null,
      pb: sa === sb && !isGroupMatch ? pb : null,
      done,
      w: sa === sb && !isGroupMatch ? w : null,
      startedAt: done ? null : prevRec?.startedAt ?? null,
      endedMinute,
      paused: done ? false : prevRec?.paused ?? false,
      elapsedSeconds: finalSeconds,
      period: done ? 'FT' : prevRec?.period,
      lineupA: prevRec?.lineupA,
      lineupB: prevRec?.lineupB,
      events: prevRec?.events ?? [],
      motm: prevRec?.motm ?? null,
    };
  }

  const afterWinner = getDynamicWinnerTeamId(
    matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
  if (beforeWinner !== afterWinner) {
    let nextNo = def.nextMatchNo;
    while (nextNo) {
      delete state.matches[nextNo];
      const nextDef = state.bracket.find((b) => b.matchNo === nextNo);
      nextNo = nextDef?.nextMatchNo ?? null;
    }
  }

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function updateDynamicTeam(
  slug: string,
  userId: string,
  teamId: string,
  patch: { name?: string; short?: string; hue?: number }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const team = state.teams[teamId];
  if (!team) return { ok: false, error: 'দলটি পাওয়া যায়নি।' };

  if (typeof patch.name === 'string') {
    const trimmed = patch.name.trim();
    if (!trimmed || trimmed.length > 80) {
      return { ok: false, error: 'দলের নাম ১ থেকে ৮০ অক্ষরের মধ্যে হতে হবে।' };
    }
    team.name = trimmed;
  }
  if (typeof patch.short === 'string') {
    const trimmed = patch.short.trim();
    if (!trimmed || trimmed.length > 4) {
      return { ok: false, error: 'সংক্ষিপ্ত নাম ১ থেকে ৪ অক্ষরের মধ্যে হতে হবে।' };
    }
    team.short = trimmed;
  }
  if (typeof patch.hue === 'number' && Number.isFinite(patch.hue)) {
    team.hue = Math.max(0, Math.min(360, Math.round(patch.hue)));
  }

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function setDynamicTeamLogo(
  slug: string,
  userId: string,
  teamId: string,
  dataUrl: string | null
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const team = state.teams[teamId];
  if (!team) return { ok: false, error: 'দলটি পাওয়া যায়নি।' };

  if (dataUrl === null) {
    team.logo = null;
  } else {
    const validated = validateImageDataUrl(dataUrl);
    if (!validated.ok) return validated;
    team.logo = validated.normalizedDataUrl;
  }

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function updateDynamicSettings(
  slug: string,
  userId: string,
  input: {
    title?: string;
    subtitle?: string;
    venue?: string;
    venues?: string[];
    halfMinutes?: number;
    etHalfMinutes?: number;
    schedule?: ScheduleDay[];
  }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }

  if (typeof input.title === 'string' && input.title.trim()) {
    state.title = input.title.trim().slice(0, 100);
  }
  if (typeof input.subtitle === 'string') {
    state.subtitle = input.subtitle.trim().slice(0, 120);
  }
  if (typeof input.venue === 'string') {
    state.venue = input.venue.trim().slice(0, 120);
  }
  if (typeof input.halfMinutes === 'number' && Number.isFinite(input.halfMinutes)) {
    state.halfMinutes = Math.max(5, Math.min(60, Math.floor(input.halfMinutes)));
  }
  if (typeof input.etHalfMinutes === 'number' && Number.isFinite(input.etHalfMinutes)) {
    state.etHalfMinutes = Math.max(5, Math.min(30, Math.floor(input.etHalfMinutes)));
  }
  if (Array.isArray(input.venues)) {
    const unique = new Set<string>();
    for (const v of input.venues) {
      if (typeof v === 'string' && v.trim()) {
        unique.add(v.trim().slice(0, 120));
      }
      if (unique.size >= 20) break;
    }
    state.venues = Array.from(unique);
  }
  if (Array.isArray(input.schedule)) {
    const validMatchNos = new Set(state.bracket.map((b) => b.matchNo));
    const sanitized: ScheduleDay[] = [];
    for (let i = 0; i < input.schedule.length && i < 20; i++) {
      const d = input.schedule[i];
      if (!d || typeof d !== 'object') continue;
      const date = typeof d.date === 'string' ? d.date.trim().slice(0, 40) : '';
      const weekday = typeof d.weekday === 'string' ? d.weekday.trim().slice(0, 30) : '';
      if (!date) continue;
      const slots: { matchNo: number; time: string; venue?: string; stage?: string }[] = [];
      if (Array.isArray(d.matches)) {
        for (const slot of d.matches) {
          if (!slot || typeof slot !== 'object') continue;
          const no = Number(slot.matchNo);
          const time = typeof slot.time === 'string' ? slot.time.trim().slice(0, 30) : '';
          if (validMatchNos.has(no) && time) {
            slots.push({
              matchNo: no,
              time,
              ...(typeof slot.venue === 'string' && slot.venue.trim()
                ? { venue: slot.venue.trim().slice(0, 120) }
                : {}),
              ...(typeof slot.stage === 'string' && slot.stage.trim()
                ? { stage: slot.stage.trim().slice(0, 60) }
                : {}),
            });
          }
        }
      }
      sanitized.push({
        id: typeof d.id === 'string' && d.id.trim() ? d.id.trim().slice(0, 24) : `day-${i + 1}`,
        date,
        weekday: weekday || '—',
        matches: slots,
      });
    }
    state.schedule = sanitized;
  }

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function setDynamicMedia(
  slug: string,
  userId: string,
  kind: 'banner' | 'trophy' | 'logo',
  dataUrl: string | null
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }

  let value: string | null = null;
  if (dataUrl !== null) {
    const validated = validateImageDataUrl(dataUrl);
    if (!validated.ok) return validated;
    value = validated.normalizedDataUrl;
  }

  if (kind === 'banner') state.bannerDataUrl = value;
  else if (kind === 'trophy') state.trophyDataUrl = value;
  else state.logoDataUrl = value;

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function deleteDynamicTournament(
  slug: string,
  userId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (state.ownerId !== userId) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট মুছে ফেলার অনুমতি নেই।' };
  }
  const db = getDbPool();
  await db.query('DELETE FROM tournaments WHERE id = $1 AND owner_id = $2', [state.id, userId]);
  return { ok: true };
}

export async function updateDynamicMatchup(
  slug: string,
  userId: string,
  matchNo: number,
  sourceA: DynamicMatchSource,
  sourceB: DynamicMatchSource
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const def = state.bracket.find((b) => b.matchNo === matchNo);
  if (!def) return { ok: false, error: 'অবৈধ ম্যাচ নম্বর।' };

  const isValidSource = (src: DynamicMatchSource): boolean => {
    if (src?.type === 'team') return Boolean(state.teams[src.teamId]);
    if (src?.type === 'winner') {
      return src.matchNo !== matchNo && state.bracket.some((b) => b.matchNo === src.matchNo);
    }
    return false;
  };
  if (!isValidSource(sourceA) || !isValidSource(sourceB)) {
    return { ok: false, error: 'অবৈধ দল বা ম্যাচ নির্বাচন।' };
  }
  if (JSON.stringify(sourceA) === JSON.stringify(sourceB)) {
    return { ok: false, error: 'একই দল নিজের বিপক্ষে খেলতে পারবে না।' };
  }

  def.sourceA = sourceA;
  def.sourceB = sourceB;
  delete state.matches[matchNo];
  let nextNo = def.nextMatchNo;
  while (nextNo) {
    delete state.matches[nextNo];
    const nextDef = state.bracket.find((b) => b.matchNo === nextNo);
    nextNo = nextDef?.nextMatchNo ?? null;
  }

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function updateDynamicMatchInfo(
  slug: string,
  userId: string,
  matchNo: number,
  info: { date?: string; time?: string; venue?: string }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const def = state.bracket.find((b) => b.matchNo === matchNo);
  if (!def) return { ok: false, error: 'অবৈধ ম্যাচ নম্বর।' };

  const clean = (v: unknown, max: number) =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

  def.date = clean(info.date, 40);
  def.time = clean(info.time, 40);
  def.venue = clean(info.venue, 120);

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function deleteDynamicMatch(
  slug: string,
  userId: string,
  matchNo: number
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const idx = state.bracket.findIndex((b) => b.matchNo === matchNo);
  if (idx === -1) return { ok: false, error: 'ম্যাচটি পাওয়া যায়নি।' };
  if (state.matches[matchNo]?.done) {
    return { ok: false, error: 'ম্যাচ শেষ হয়ে গেছে — সম্পন্ন ম্যাচ ডিলিট করা যাবে না।' };
  }

  state.bracket.splice(idx, 1);
  delete state.matches[matchNo];
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function addDynamicTeamPlayer(
  slug: string,
  userId: string,
  teamId: string,
  input: { name: string; jerseyNo: number; position?: PlayerPosition }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const team = state.teams[teamId];
  if (!team) return { ok: false, error: 'দলটি পাওয়া যায়নি।' };

  const players = team.players ?? [];
  if (players.length >= 20) {
    return { ok: false, error: 'একটি দলে সর্বোচ্চ ২০ জন খেলোয়াড় যোগ করা যাবে।' };
  }
  const name = (input.name || '').trim();
  if (name.length < 1 || name.length > 60) {
    return { ok: false, error: 'খেলোয়াড়ের নাম ১ থেকে ৬০ অক্ষরের মধ্যে হতে হবে।' };
  }
  const jerseyNo = Math.floor(Number(input.jerseyNo));
  if (!Number.isFinite(jerseyNo) || jerseyNo < 0 || jerseyNo > 99) {
    return { ok: false, error: 'জার্সি নম্বর ০ থেকে ৯৯-এর মধ্যে হতে হবে।' };
  }
  if (players.some((p) => p.jerseyNo === jerseyNo)) {
    return { ok: false, error: `এই দলে #${jerseyNo} জার্সি নম্বর আগেই আছে।` };
  }

  const ALLOWED_POSITIONS = new Set<PlayerPosition>([
    'GK',
    'LB',
    'CB',
    'RB',
    'CDM',
    'CM',
    'CAM',
    'LW',
    'ST',
    'RW',
    'DEF',
    'MID',
    'FWD',
  ]);
  const pos: PlayerPosition =
    input.position && ALLOWED_POSITIONS.has(input.position) ? input.position : 'CM';

  team.players = [...players, { id: crypto.randomUUID().slice(0, 8), name, jerseyNo, position: pos }];
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function removeDynamicTeamPlayer(
  slug: string,
  userId: string,
  teamId: string,
  playerId: string
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const team = state.teams[teamId];
  if (!team) return { ok: false, error: 'দলটি পাওয়া যায়নি।' };

  team.players = (team.players ?? []).filter((p) => p.id !== playerId);
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function startDynamicMatch(
  slug: string,
  userId: string,
  matchNo: number,
  lineup?: { lineupA?: string[]; lineupB?: string[] }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const resolved = resolveDynamicMatchTeams(
    matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
  if (!resolved[0] || !resolved[1]) {
    return { ok: false, error: 'এই ম্যাচের দুই দল এখনো নির্ধারিত হয়নি।' };
  }

  const prev = state.matches[matchNo];
  const teamA = state.teams[resolved[0]];
  const teamB = state.teams[resolved[1]];
  const defaultLineupA = (teamA?.players ?? []).slice(0, 11).map((p) => p.id);
  const defaultLineupB = (teamB?.players ?? []).slice(0, 11).map((p) => p.id);

  state.matches[matchNo] = {
    sa: prev?.sa ?? 0,
    sb: prev?.sb ?? 0,
    pa: prev?.pa ?? null,
    pb: prev?.pb ?? null,
    done: false,
    w: null,
    startedAt: prev?.startedAt ?? new Date().toISOString(),
    endedMinute: null,
    paused: false,
    elapsedSeconds: prev?.elapsedSeconds ?? 0,
    period: prev?.period ?? '1H',
    lineupA: lineup?.lineupA ?? prev?.lineupA ?? defaultLineupA,
    lineupB: lineup?.lineupB ?? prev?.lineupB ?? defaultLineupB,
    events: prev?.events ?? [],
    motm: prev?.motm ?? null,
  };

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function setDynamicMatchLineup(
  slug: string,
  userId: string,
  matchNo: number,
  lineup: { lineupA?: string[]; lineupB?: string[] }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const prev = state.matches[matchNo];
  state.matches[matchNo] = {
    sa: prev?.sa ?? 0,
    sb: prev?.sb ?? 0,
    pa: prev?.pa ?? null,
    pb: prev?.pb ?? null,
    done: prev?.done ?? false,
    w: prev?.w ?? null,
    startedAt: prev?.startedAt ?? null,
    endedMinute: prev?.endedMinute ?? null,
    lineupA: Array.isArray(lineup.lineupA) ? lineup.lineupA.slice(0, 20) : prev?.lineupA,
    lineupB: Array.isArray(lineup.lineupB) ? lineup.lineupB.slice(0, 20) : prev?.lineupB,
    events: prev?.events ?? [],
    motm: prev?.motm ?? null,
  };
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function addDynamicMatchEvent(
  slug: string,
  userId: string,
  matchNo: number,
  input: {
    type: 'goal' | 'yellow' | 'red' | 'sub';
    teamId: string;
    minute: number;
    playerId: string;
    inPlayerId?: string;
    assistPlayerId?: string;
  }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const resolved = resolveDynamicMatchTeams(
    matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
  if (!resolved[0] || !resolved[1]) {
    return { ok: false, error: 'এই ম্যাচের দুই দল এখনো নির্ধারিত হয়নি।' };
  }
  if (input.teamId !== resolved[0] && input.teamId !== resolved[1]) {
    return { ok: false, error: 'অবৈধ দল।' };
  }
  const team = state.teams[input.teamId];
  const playerExists = (team?.players ?? []).some((p) => p.id === input.playerId);
  if (!playerExists) {
    return { ok: false, error: 'খেলোয়াড় নির্বাচন করুন।' };
  }
  if (input.type === 'sub') {
    const inExists = (team?.players ?? []).some((p) => p.id === input.inPlayerId);
    if (!inExists || input.inPlayerId === input.playerId) {
      return { ok: false, error: 'সঠিক ইন এবং আউট খেলোয়াড় নির্বাচন করুন।' };
    }
  }
  const minute = Math.max(0, Math.min(150, Math.floor(Number(input.minute) || 1)));

  const prev = state.matches[matchNo];
  let sa = prev?.sa ?? 0;
  let sb = prev?.sb ?? 0;
  if (input.type === 'goal') {
    if (input.teamId === resolved[0]) sa += 1;
    else sb += 1;
  }

  const newEvent: MatchEventItem = {
    id: crypto.randomUUID().slice(0, 8),
    type: input.type,
    teamId: input.teamId,
    minute,
    playerId: input.playerId,
    ...(input.type === 'sub' && input.inPlayerId ? { inPlayerId: input.inPlayerId } : {}),
    ...(input.type === 'goal' &&
    input.assistPlayerId &&
    input.assistPlayerId !== input.playerId &&
    (team?.players ?? []).some((p) => p.id === input.assistPlayerId)
      ? { assistPlayerId: input.assistPlayerId }
      : {}),
  };

  state.matches[matchNo] = {
    sa,
    sb,
    pa: prev?.pa ?? null,
    pb: prev?.pb ?? null,
    done: prev?.done ?? false,
    w: prev?.w ?? null,
    startedAt: prev?.startedAt ?? new Date().toISOString(),
    endedMinute: prev?.endedMinute ?? null,
    lineupA: prev?.lineupA,
    lineupB: prev?.lineupB,
    events: [...(prev?.events ?? []), newEvent],
    motm: prev?.motm ?? null,
  };

  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function removeDynamicMatchEvent(
  slug: string,
  userId: string,
  matchNo: number,
  eventId: string
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const rec = state.matches[matchNo];
  if (!rec) return { ok: false, error: 'ম্যাচ রেকর্ড পাওয়া যায়নি।' };
  const resolved = resolveDynamicMatchTeams(
    matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
  const target = (rec.events ?? []).find((e) => e.id === eventId);
  if (target && target.type === 'goal') {
    if (target.teamId === resolved[0]) rec.sa = Math.max(0, (rec.sa ?? 0) - 1);
    else if (target.teamId === resolved[1]) rec.sb = Math.max(0, (rec.sb ?? 0) - 1);
  }
  rec.events = (rec.events ?? []).filter((e) => e.id !== eventId);
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function togglePauseDynamicMatch(
  slug: string,
  userId: string,
  matchNo: number,
  pause: boolean
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const prev = state.matches[matchNo];
  if (!prev || (!prev.startedAt && !prev.elapsedSeconds)) {
    return { ok: false, error: 'ম্যাচ এখনো শুরু হয়নি।' };
  }
  if (prev.done) {
    return { ok: false, error: 'সম্পন্ন ম্যাচের সময় পরিবর্তন করা যাবে না।' };
  }

  if (pause) {
    const totalSec = getMatchElapsedSeconds(prev);
    state.matches[matchNo] = {
      ...prev,
      paused: true,
      elapsedSeconds: totalSec,
      startedAt: null,
    };
  } else {
    state.matches[matchNo] = {
      ...prev,
      paused: false,
      elapsedSeconds: prev.elapsedSeconds ?? 0,
      startedAt: new Date().toISOString(),
    };
  }
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function updateDynamicTeamPlayer(
  slug: string,
  userId: string,
  teamId: string,
  playerId: string,
  input: { name?: string; jerseyNo?: number; position?: PlayerPosition }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const team = state.teams[teamId];
  if (!team) return { ok: false, error: 'দলটি পাওয়া যায়নি।' };

  const players = team.players ?? [];
  const idx = players.findIndex((p) => p.id === playerId);
  if (idx === -1) return { ok: false, error: 'খেলোয়াড় পাওয়া যায়নি।' };

  const current = players[idx];
  const name = typeof input.name === 'string' ? input.name.trim() : current.name;
  if (name.length < 1 || name.length > 60) {
    return { ok: false, error: 'খেলোয়াড়ের নাম ১ থেকে ৬০ অক্ষরের মধ্যে হতে হবে।' };
  }
  const jerseyNo =
    input.jerseyNo !== undefined ? Math.floor(Number(input.jerseyNo)) : current.jerseyNo;
  if (!Number.isFinite(jerseyNo) || jerseyNo < 0 || jerseyNo > 99) {
    return { ok: false, error: 'জার্সি নম্বর ০ থেকে ৯৯-এর মধ্যে হতে হবে।' };
  }
  if (players.some((p) => p.id !== playerId && p.jerseyNo === jerseyNo)) {
    return { ok: false, error: `এই দলে #${jerseyNo} জার্সি নম্বর আগেই আছে।` };
  }

  const ALLOWED = new Set<PlayerPosition>([
    'GK',
    'LB',
    'CB',
    'RB',
    'CDM',
    'CM',
    'CAM',
    'LW',
    'ST',
    'RW',
    'DEF',
    'MID',
    'FWD',
  ]);
  const position =
    input.position && ALLOWED.has(input.position) ? input.position : current.position ?? 'CM';

  players[idx] = { ...current, name, jerseyNo, position };
  team.players = players;
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function setDynamicMatchPeriod(
  slug: string,
  userId: string,
  matchNo: number,
  period: '1H' | 'HT' | '2H' | 'FT' | 'ET1' | 'ET_HT' | 'ET2' | 'PEN'
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const resolved = resolveDynamicMatchTeams(
    matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
  if (!resolved[0] || !resolved[1]) {
    return { ok: false, error: 'এই ম্যাচের দুই দল এখনো নির্ধারিত হয়নি।' };
  }
  const prev = state.matches[matchNo];
  const halfSec = Math.max(5, Math.min(60, Math.floor(state.halfMinutes ?? 45))) * 60;
  const fullSec = halfSec * 2;
  const etHalfSec = Math.max(5, Math.min(30, Math.floor(state.etHalfMinutes ?? 15))) * 60;

  const base = {
    sa: prev?.sa ?? 0,
    sb: prev?.sb ?? 0,
    pa: prev?.pa ?? null,
    pb: prev?.pb ?? null,
    done: false,
    w: null as 0 | 1 | null,
    endedMinute: null,
    lineupA: prev?.lineupA,
    lineupB: prev?.lineupB,
    events: prev?.events ?? [],
    motm: prev?.motm ?? null,
  };

  if (period === 'HT') {
    state.matches[matchNo] = { ...base, startedAt: null, paused: true, elapsedSeconds: halfSec, period };
  } else if (period === '2H') {
    state.matches[matchNo] = {
      ...base,
      startedAt: new Date().toISOString(),
      paused: false,
      elapsedSeconds: halfSec,
      period,
    };
  } else if (period === 'FT') {
    state.matches[matchNo] = {
      ...base,
      startedAt: null,
      paused: true,
      elapsedSeconds: fullSec,
      period: 'FT',
    };
  } else if (period === 'ET1') {
    state.matches[matchNo] = {
      ...base,
      startedAt: new Date().toISOString(),
      paused: false,
      elapsedSeconds: fullSec,
      period,
    };
  } else if (period === 'ET_HT') {
    state.matches[matchNo] = {
      ...base,
      startedAt: null,
      paused: true,
      elapsedSeconds: fullSec + etHalfSec,
      period,
    };
  } else if (period === 'ET2') {
    state.matches[matchNo] = {
      ...base,
      startedAt: new Date().toISOString(),
      paused: false,
      elapsedSeconds: fullSec + etHalfSec,
      period,
    };
  } else if (period === 'PEN') {
    state.matches[matchNo] = {
      ...base,
      startedAt: null,
      paused: true,
      elapsedSeconds: Math.max(prev?.elapsedSeconds ?? 0, fullSec),
      period,
    };
  } else {
    state.matches[matchNo] = {
      ...base,
      startedAt: new Date().toISOString(),
      paused: false,
      elapsedSeconds: 0,
      period: '1H',
    };
  }
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function getSuperAdminOverview(): Promise<{
  stats: { totalUsers: number; totalTournaments: number; totalLiveMatches: number };
  users: Array<{
    id: string;
    name: string;
    email: string;
    tournamentCount: number;
    createdAt: string;
  }>;
  tournaments: DynamicTournamentSummary[];
}> {
  if (!isDatabaseConfigured()) {
    return {
      stats: { totalUsers: 0, totalTournaments: 0, totalLiveMatches: 0 },
      users: [],
      tournaments: [],
    };
  }
  await ensureDbSchema();
  const db = getDbPool();
  const [userRows, tournaments] = await Promise.all([
    db.query<{
      id: string;
      name: string;
      email: string;
      tournament_count: string;
      created_at: Date;
    }>(
      `SELECT u.id, u.name, u.email, COUNT(t.id)::text AS tournament_count, u.created_at
       FROM users u
       LEFT JOIN tournaments t ON t.owner_id = u.id
       GROUP BY u.id
       ORDER BY u.created_at DESC
       LIMIT 200`
    ),
    listTournaments(),
  ]);

  const totalLiveMatches = tournaments.reduce(
    (sum, t) => sum + (t.liveMatches?.length ?? 0),
    0
  );

  return {
    stats: {
      totalUsers: userRows.rows.length,
      totalTournaments: tournaments.length,
      totalLiveMatches,
    },
    users: userRows.rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      tournamentCount: Number(u.tournament_count) || 0,
      createdAt: u.created_at.toISOString(),
    })),
    tournaments,
  };
}

export async function adminDeleteUser(
  userId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) return { ok: false, error: 'DATABASE_URL সেট করা নেই।' };
  await ensureDbSchema();
  const db = getDbPool();
  const res = await db.query('DELETE FROM users WHERE id = $1', [userId]);
  if (!res.rowCount) return { ok: false, error: 'ইউজার পাওয়া যায়নি।' };
  return { ok: true };
}

export async function adminDeleteTournament(
  slug: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) return { ok: false, error: 'DATABASE_URL সেট করা নেই।' };
  await ensureDbSchema();
  const db = getDbPool();
  const res = await db.query('DELETE FROM tournaments WHERE slug = $1', [slug]);
  if (!res.rowCount) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  return { ok: true };
}

export function getGoogleClientId(): string {
  return (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
}

export async function loginWithGoogle(
  credential: string
): Promise<{ ok: true; user: UserProfile; token: string } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, error: 'DATABASE_URL কনফিগার করা নেই।' };
  }
  const clientId = getGoogleClientId();
  if (!clientId) {
    return { ok: false, error: 'Google লগইন কনফিগার করা নেই।' };
  }
  const idToken = credential.trim();
  if (!idToken) {
    return { ok: false, error: 'অবৈধ Google টোকেন।' };
  }

  let info: {
    aud?: string;
    email?: string;
    email_verified?: string | boolean;
    name?: string;
    exp?: string;
  };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const resp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      { signal: ctrl.signal }
    ).finally(() => clearTimeout(timer));
    if (!resp.ok) {
      return { ok: false, error: 'Google টোকেন যাচাই করা যায়নি।' };
    }
    info = (await resp.json()) as typeof info;
  } catch {
    return { ok: false, error: 'Google সার্ভারে সংযোগ করা যায়নি।' };
  }

  if (info.aud !== clientId) {
    return { ok: false, error: 'Google Client ID মিলছে না।' };
  }
  if (info.exp && Number(info.exp) * 1000 <= Date.now()) {
    return { ok: false, error: 'Google টোকেনের মেয়াদ শেষ হয়েছে।' };
  }
  const verified = info.email_verified === true || info.email_verified === 'true';
  const email = typeof info.email === 'string' ? info.email.trim().toLowerCase() : '';
  if (!verified || !email) {
    return { ok: false, error: 'ভেরিফায়েড Google ইমেইল পাওয়া যায়নি।' };
  }

  await ensureDbSchema();
  const db = getDbPool();
  const existing = await db.query<{
    id: string;
    name: string;
    email: string;
    password_set: boolean;
  }>('SELECT id, name, email, password_set FROM users WHERE email = $1', [email]);

  let user: UserProfile;
  if (existing.rows[0]) {
    user = {
      id: existing.rows[0].id,
      name: existing.rows[0].name,
      email: existing.rows[0].email,
      ...(existing.rows[0].password_set === false ? { needsPasswordSetup: true } : {}),
    };
  } else {
    const rawName = typeof info.name === 'string' ? info.name.trim() : '';
    const name = (rawName || email.split('@')[0] || 'User').slice(0, 60);
    user = {
      id: crypto.randomUUID(),
      name,
      email,
      needsPasswordSetup: true,
    };
    const randomPass = hashPassword(crypto.randomBytes(24).toString('hex'));
    await db.query(
      'INSERT INTO users (id, name, email, password_hash, password_set) VALUES ($1, $2, $3, $4, FALSE)',
      [user.id, user.name, user.email, randomPass]
    );
  }

  return { ok: true, user, token: issueUserToken(user) };
}

export async function setInitialUserPassword(
  userId: string,
  password: string,
  confirmPassword: string
): Promise<{ ok: true; user: UserProfile; token: string } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) return { ok: false, error: 'DATABASE_URL সেট করা নেই।' };
  if (password.length < 6 || password.length > 128) {
    return { ok: false, error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }
  if (password !== confirmPassword) {
    return { ok: false, error: 'পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।' };
  }
  await ensureDbSchema();
  const db = getDbPool();
  const { rows } = await db.query<{ id: string; name: string; email: string }>(
    'UPDATE users SET password_hash = $1, password_set = TRUE WHERE id = $2 RETURNING id, name, email',
    [hashPassword(password), userId]
  );
  if (!rows[0]) return { ok: false, error: 'ইউজার পাওয়া যায়নি।' };
  const user: UserProfile = {
    id: rows[0].id,
    name: rows[0].name,
    email: rows[0].email,
    needsPasswordSetup: false,
  };
  return { ok: true, user, token: issueUserToken(user) };
}

export async function updateUserProfile(
  userId: string,
  name: string
): Promise<{ ok: true; user: UserProfile; token: string } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) return { ok: false, error: 'DATABASE_URL সেট করা নেই।' };
  const cleanName = name.trim();
  if (cleanName.length < 2) {
    return { ok: false, error: 'নাম কমপক্ষে ২ অক্ষরের হতে হবে।' };
  }
  await ensureDbSchema();
  const db = getDbPool();
  const { rows } = await db.query<{ id: string; name: string; email: string }>(
    'UPDATE users SET name = $1 WHERE id = $2 RETURNING id, name, email',
    [cleanName.slice(0, 80), userId]
  );
  if (!rows[0]) return { ok: false, error: 'ইউজার পাওয়া যায়নি।' };
  const user: UserProfile = { id: rows[0].id, name: rows[0].name, email: rows[0].email };
  return { ok: true, user, token: issueUserToken(user) };
}

export async function changeUserPassword(
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) return { ok: false, error: 'DATABASE_URL সেট করা নেই।' };
  if (newPassword.length < 6) {
    return { ok: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }
  await ensureDbSchema();
  const db = getDbPool();
  const { rows } = await db.query<{ id: string; password_hash: string }>(
    'SELECT id, password_hash FROM users WHERE id = $1',
    [userId]
  );
  if (!rows[0]) return { ok: false, error: 'ইউজার পাওয়া যায়নি।' };
  if (!verifyScrypt(currentPassword, rows[0].password_hash)) {
    return { ok: false, error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' };
  }
  await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
    hashPassword(newPassword),
    userId,
  ]);
  return { ok: true };
}

export async function addTournamentModerator(
  slug: string,
  ownerId: string,
  email: string
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (state.ownerId !== ownerId) {
    return { ok: false, error: 'শুধুমাত্র টুর্নামেন্টের মূল মালিক মডারেটর যোগ করতে পারবেন।' };
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return { ok: false, error: 'ইমেইল লিখুন।' };
  await ensureDbSchema();
  const db = getDbPool();
  const { rows } = await db.query<{ id: string; name: string; email: string }>(
    'SELECT id, name, email FROM users WHERE email = $1',
    [cleanEmail]
  );
  if (!rows[0]) {
    return { ok: false, error: 'এই ইমেইলে কোনো রেজিস্টার্ড অ্যাকাউন্ট পাওয়া যায়নি।' };
  }
  if (rows[0].id === state.ownerId) {
    return { ok: false, error: 'আপনি নিজেই এই টুর্নামেন্টের মালিক।' };
  }
  const existing = state.moderators ?? [];
  if (existing.some((m) => m.id === rows[0].id)) {
    return { ok: false, error: 'এই ইউজার ইতিমধ্যেই মডারেটর হিসেবে যুক্ত আছেন।' };
  }
  state.moderators = [...existing, { id: rows[0].id, name: rows[0].name, email: rows[0].email }];
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function removeTournamentModerator(
  slug: string,
  ownerId: string,
  modId: string
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (state.ownerId !== ownerId) {
    return { ok: false, error: 'শুধুমাত্র টুর্নামেন্টের মূল মালিক মডারেটর সরাতে পারবেন।' };
  }
  state.moderators = (state.moderators ?? []).filter((m) => m.id !== modId);
  return { ok: true, tournament: await saveDynamicTournament(state) };
}

export async function setDynamicMatchMotm(
  slug: string,
  userId: string,
  matchNo: number,
  motm: { teamId: string; playerId: string } | null
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (!canManageTournament(state, userId)) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const prev = state.matches[matchNo];
  if (!prev) {
    return { ok: false, error: 'আগে ম্যাচটি শুরু করুন বা স্কোর দিন।' };
  }
  if (motm) {
    const resolved = resolveDynamicMatchTeams(
    matchNo,
    state.bracket,
    state.matches,
    new Set(),
    state.groupConfig
  );
    if (motm.teamId !== resolved[0] && motm.teamId !== resolved[1]) {
      return { ok: false, error: 'অবৈধ দল।' };
    }
    const team = state.teams[motm.teamId];
    if (!(team?.players ?? []).some((p) => p.id === motm.playerId)) {
      return { ok: false, error: 'খেলোয়াড় পাওয়া যায়নি।' };
    }
  }
  state.matches[matchNo] = {
    ...prev,
    motm: motm ?? null,
  };
  return { ok: true, tournament: await saveDynamicTournament(state) };
}
