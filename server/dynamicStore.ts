import crypto from 'node:crypto';
import type {
  DynamicMatchSource,
  DynamicTournamentState,
  DynamicTournamentSummary,
  MatchRecord,
  ScheduleDay,
  UserProfile,
} from '../src/types/tournament.ts';
import {
  createInitialTeams,
  generateDynamicBracket,
  getDynamicWinnerTeamId,
  resolveDynamicMatchTeams,
} from '../src/utils/dynamicBracket.ts';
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
  exp: number;
}

export function issueUserToken(user: UserProfile): string {
  const payload: UserTokenPayload = {
    sub: 'user',
    uid: user.id,
    name: user.name,
    email: user.email,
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
    return { id: payload.uid, name: payload.name, email: payload.email };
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
  }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, error: 'DATABASE_URL কনফিগার করা নেই।' };
  }
  const title = input.title.trim();
  if (title.length < 2 || title.length > 100) {
    return { ok: false, error: 'টুর্নামেন্টের নাম ২ থেকে ১০০ অক্ষরের মধ্যে হতে হবে।' };
  }
  const teamCount = Math.floor(Number(input.teamCount));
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
    ? `SELECT t.id, t.slug, t.owner_id, u.name AS owner_name, t.title, t.subtitle, t.venue, t.team_count, t.created_at, t.updated_at
       FROM tournaments t JOIN users u ON u.id = t.owner_id
       WHERE t.owner_id = $1
       ORDER BY t.updated_at DESC LIMIT 50`
    : `SELECT t.id, t.slug, t.owner_id, u.name AS owner_name, t.title, t.subtitle, t.venue, t.team_count, t.created_at, t.updated_at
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
    created_at: Date;
    updated_at: Date;
  }>(query, ownerId ? [ownerId] : []);

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    title: r.title,
    subtitle: r.subtitle,
    venue: r.venue,
    teamCount: r.team_count,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  }));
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

export async function updateDynamicMatch(
  slug: string,
  userId: string,
  matchNo: number,
  record: MatchRecord | null
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (state.ownerId !== userId) {
    return { ok: false, error: 'আপনার এই টুর্নামেন্ট এডিট করার অনুমতি নেই।' };
  }
  const def = state.bracket.find((b) => b.matchNo === matchNo);
  if (!def) return { ok: false, error: 'অবৈধ ম্যাচ নম্বর।' };

  const beforeWinner = getDynamicWinnerTeamId(matchNo, state.bracket, state.matches);

  if (record === null) {
    delete state.matches[matchNo];
  } else {
    const resolved = resolveDynamicMatchTeams(matchNo, state.bracket, state.matches);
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

    if (sa === sb) {
      if (pa !== null && pb !== null) {
        if (done && pa === pb) {
          return { ok: false, error: 'টাইব্রেকার স্কোর সমান হতে পারবে না।' };
        }
        w = pa > pb ? 0 : pb > pa ? 1 : null;
      } else if (done && w === null) {
        return { ok: false, error: 'স্কোর সমান হলে উভয় দলের টাইব্রেকার স্কোর দিন।' };
      }
    }

    state.matches[matchNo] = {
      sa,
      sb,
      pa: sa === sb ? pa : null,
      pb: sa === sb ? pb : null,
      done,
      w: sa === sb ? w : null,
    };
  }

  const afterWinner = getDynamicWinnerTeamId(matchNo, state.bracket, state.matches);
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
  if (state.ownerId !== userId) {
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
  if (state.ownerId !== userId) {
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
    schedule?: ScheduleDay[];
  }
): Promise<{ ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }> {
  const state = await getDynamicTournamentBySlug(slug);
  if (!state) return { ok: false, error: 'টুর্নামেন্ট পাওয়া যায়নি।' };
  if (state.ownerId !== userId) {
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
  if (state.ownerId !== userId) {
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
  if (state.ownerId !== userId) {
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
  if (state.ownerId !== userId) {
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
  if (state.ownerId !== userId) {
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
