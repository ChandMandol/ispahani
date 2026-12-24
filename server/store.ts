import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureDbSchema, getDbPool, isDatabaseConfigured } from './db.ts';
import type {
  MatchRecord,
  MatchSource,
  PublicTournamentState,
  ScheduleDay,
  TeamInfo,
  TournamentSettings,
} from '../src/types/tournament.ts';
import {
  INITIAL_SCHEDULE,
  INITIAL_SETTINGS,
  INITIAL_TEAMS,
  MATCH_DEFS,
  NEXT_MATCH,
  getWinnerTeamId,
  resolveMatchTeams,
} from '../src/utils/bracket.ts';

interface StoredData {
  settings: TournamentSettings;
  teams: Record<string, TeamInfo>;
  matches: Record<number, MatchRecord>;
  matchDefs?: Record<number, [MatchSource, MatchSource]>;
  schedule: ScheduleDay[];
  bannerId: string | null;
  trophyId: string | null;
  logoId: string | null;
  adminPasswordHash: string | null;
  updatedAt: string;
}

const DATA_DIR = process.env.DATA_DIR?.trim()
  ? path.resolve(process.env.DATA_DIR.trim())
  : process.env.VERCEL
    ? path.join(os.tmpdir(), 'ispahani-tournament-data')
    : path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'tournament.json');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const KV_KEY = process.env.TOURNAMENT_KV_KEY?.trim() || 'ispahani:tournament:v1';

function getKvConfig(): { url: string; token: string } | null {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).trim();
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

export function isPersistentKvEnabled(): boolean {
  return getKvConfig() !== null;
}

async function kvCommand(command: unknown[]): Promise<unknown> {
  const kv = getKvConfig();
  if (!kv) return null;
  const res = await fetch(kv.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${kv.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) {
    throw new Error(`KV request failed with status ${res.status}`);
  }
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
  return data.result ?? null;
}

export const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : process.env.VERCEL
      ? crypto
          .createHash('sha256')
          .update(
            `${process.env.VERCEL_PROJECT_ID || process.env.VERCEL_URL || 'vercel-runtime'}:${process.env.ADMIN_PASSWORD || ''}`
          )
          .digest('hex')
      : crypto.randomBytes(32).toString('hex');

export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const revokedTokens = new Map<string, number>();

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function createDefaultState(): StoredData {
  return {
    settings: { ...INITIAL_SETTINGS },
    teams: structuredClone(INITIAL_TEAMS),
    matches: {},
    schedule: structuredClone(INITIAL_SCHEDULE),
    bannerId: null,
    trophyId: null,
    logoId: null,
    adminPasswordHash: null,
    updatedAt: new Date().toISOString(),
  };
}

let cachedState: StoredData | null = null;

function normalizeLoadedState(parsed: Partial<StoredData>): StoredData {
  const def = createDefaultState();
  const mergedTeams: Record<string, TeamInfo> = { ...def.teams };
  if (parsed.teams && typeof parsed.teams === 'object') {
    for (const id of Object.keys(def.teams)) {
      const candidate = parsed.teams[id];
      if (candidate && typeof candidate === 'object') {
        mergedTeams[id] = {
          id,
          name: typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim() : def.teams[id].name,
          short: typeof candidate.short === 'string' && candidate.short.trim() ? candidate.short.trim() : def.teams[id].short,
          hue: typeof candidate.hue === 'number' && Number.isFinite(candidate.hue) ? candidate.hue : def.teams[id].hue,
          logo:
            typeof candidate.logo === 'string' && isValidTeamLogoValue(candidate.logo)
              ? candidate.logo
              : null,
        };
      }
    }
  }
  const mergedMatches: Record<number, MatchRecord> = {};
  if (parsed.matches && typeof parsed.matches === 'object') {
    for (const key of Object.keys(parsed.matches)) {
      const no = Number(key);
      if (MATCH_DEFS[no]) {
        const m = (parsed.matches as Record<string, unknown>)[key] as Partial<MatchRecord> | undefined;
        if (m && typeof m === 'object') {
          mergedMatches[no] = {
            sa: typeof m.sa === 'number' && Number.isFinite(m.sa) ? m.sa : null,
            sb: typeof m.sb === 'number' && Number.isFinite(m.sb) ? m.sb : null,
            pa: typeof m.pa === 'number' && Number.isFinite(m.pa) ? m.pa : null,
            pb: typeof m.pb === 'number' && Number.isFinite(m.pb) ? m.pb : null,
            done: Boolean(m.done),
            w: m.w === 0 || m.w === 1 ? m.w : null,
          };
        }
      }
    }
  }
  return {
    settings:
      parsed.settings && typeof parsed.settings === 'object'
        ? {
            titleLine1:
              typeof parsed.settings.titleLine1 === 'string' &&
              parsed.settings.titleLine1.trim() &&
              parsed.settings.titleLine1.trim() !== 'ইস্পাহানি-প্রথম আলো আন্তঃবিশ্ববিদ্যালয়'
                ? parsed.settings.titleLine1.trim()
                : def.settings.titleLine1,
            titleLine2:
              typeof parsed.settings.titleLine2 === 'string' && parsed.settings.titleLine2.trim()
                ? parsed.settings.titleLine2.trim()
                : def.settings.titleLine2,
            subtitle:
              typeof parsed.settings.subtitle === 'string' &&
              parsed.settings.subtitle.trim() &&
              parsed.settings.subtitle.trim() !== 'নকআউট পর্ব: ১২টি বিশ্ববিদ্যালয়, ম্যাচ ৩৯ থেকে ৪৯'
                ? parsed.settings.subtitle.trim()
                : def.settings.subtitle,
            venue:
              typeof parsed.settings.venue === 'string' && parsed.settings.venue.trim()
                ? parsed.settings.venue.trim()
                : def.settings.venue,
          }
        : def.settings,
    teams: mergedTeams,
    matches: mergedMatches,
    matchDefs:
      parsed.matchDefs && typeof parsed.matchDefs === 'object'
        ? (parsed.matchDefs as Record<number, [MatchSource, MatchSource]>)
        : undefined,
    schedule: (() => {
      if (!Array.isArray(parsed.schedule)) return def.schedule;
      const existingMatchNos = new Set<number>();
      for (const day of parsed.schedule) {
        if (day && Array.isArray(day.matches)) {
          for (const slot of day.matches) {
            if (slot && typeof slot.matchNo === 'number') {
              existingMatchNos.add(slot.matchNo);
            }
          }
        }
      }
      const merged = [...parsed.schedule];
      if (!existingMatchNos.has(39)) {
        const day0 = def.schedule.find((d) => d.id === 'day-0');
        if (day0) merged.unshift(day0);
      }
      if (!existingMatchNos.has(47) && !existingMatchNos.has(48)) {
        const day4 = def.schedule.find((d) => d.id === 'day-4');
        if (day4) merged.push(day4);
      }
      if (!existingMatchNos.has(49)) {
        const day5 = def.schedule.find((d) => d.id === 'day-5');
        if (day5) merged.push(day5);
      }
      return merged;
    })(),
    bannerId:
      typeof parsed.bannerId === 'string' && isValidTeamLogoValue(parsed.bannerId)
        ? parsed.bannerId
        : null,
    trophyId:
      typeof parsed.trophyId === 'string' && isValidTeamLogoValue(parsed.trophyId)
        ? parsed.trophyId
        : null,
    logoId:
      typeof parsed.logoId === 'string' && isValidTeamLogoValue(parsed.logoId)
        ? parsed.logoId
        : null,
    adminPasswordHash:
      typeof parsed.adminPasswordHash === 'string' && parsed.adminPasswordHash.includes(':')
        ? parsed.adminPasswordHash
        : null,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : def.updatedAt,
  };
}

async function loadState(): Promise<StoredData> {
  if (isDatabaseConfigured()) {
    try {
      await ensureDbSchema();
      const db = getDbPool();
      const { rows } = await db.query<{ value: Partial<StoredData> }>(
        'SELECT value FROM app_kv WHERE key = $1',
        [KV_KEY]
      );
      if (rows.length > 0 && rows[0]?.value) {
        cachedState = normalizeLoadedState(rows[0].value);
        return cachedState;
      }
      cachedState = createDefaultState();
      await saveState(cachedState);
      return cachedState;
    } catch (err) {
      if (cachedState) return cachedState;
      console.error('Postgres app_kv load failed, falling back:', err);
    }
  }

  if (getKvConfig()) {
    try {
      const raw = await kvCommand(['GET', KV_KEY]);
      if (typeof raw === 'string' && raw.length > 0) {
        const parsed = JSON.parse(raw) as Partial<StoredData>;
        cachedState = normalizeLoadedState(parsed);
        return cachedState;
      }
      cachedState = createDefaultState();
      await saveState(cachedState);
      return cachedState;
    } catch (err) {
      if (cachedState) return cachedState;
      console.error('KV load failed, falling back to local file:', err);
    }
  }

  if (cachedState) return cachedState;
  ensureDirs();
  if (!fs.existsSync(DATA_FILE)) {
    cachedState = createDefaultState();
    await saveState(cachedState);
    return cachedState;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredData>;
    cachedState = normalizeLoadedState(parsed);
    return cachedState;
  } catch {
    cachedState = createDefaultState();
    await saveState(cachedState);
    return cachedState;
  }
}

async function saveState(state: StoredData): Promise<void> {
  state.updatedAt = new Date().toISOString();
  cachedState = state;

  if (isDatabaseConfigured()) {
    await ensureDbSchema();
    const db = getDbPool();
    await db.query(
      `INSERT INTO app_kv (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [KV_KEY, JSON.stringify(state)]
    );
    return;
  }

  if (getKvConfig()) {
    await kvCommand(['SET', KV_KEY, JSON.stringify(state)]);
    return;
  }

  ensureDirs();
  const tmpFile = `${DATA_FILE}.tmp.${process.pid}`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
}

function toPublicState(s: StoredData): PublicTournamentState {
  return {
    settings: structuredClone(s.settings),
    teams: structuredClone(s.teams),
    matches: structuredClone(s.matches),
    matchDefs: s.matchDefs ? structuredClone(s.matchDefs) : structuredClone(MATCH_DEFS),
    schedule: structuredClone(s.schedule),
    bannerId: s.bannerId,
    trophyId: s.trophyId,
    logoId: s.logoId,
    updatedAt: s.updatedAt,
  };
}

export async function getPublicState(): Promise<PublicTournamentState> {
  const s = await loadState();
  return toPublicState(s);
}

export function isEnvPasswordActive(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}

export function isEnvPasswordRequired(): boolean {
  return Boolean(process.env.VERCEL) && !isEnvPasswordActive();
}

export async function needsAdminSetup(): Promise<boolean> {
  if (isEnvPasswordActive() || isEnvPasswordRequired()) return false;
  const s = await loadState();
  return !s.adminPasswordHash;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function verifyConstantTimeString(a: string, b: string): boolean {
  const da = crypto.createHash('sha256').update(a).digest();
  const db = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(da, db);
}

export async function claimAdminPassword(password: string): Promise<{ ok: boolean; error?: string }> {
  if (isEnvPasswordRequired()) {
    return {
      ok: false,
      error: 'Vercel Environment Variables-এ ADMIN_PASSWORD সেট করে তারপর লগইন করুন।',
    };
  }
  if (isEnvPasswordActive()) {
    return { ok: false, error: 'অ্যাডমিন পাসওয়ার্ড ইতিমধ্যে সার্ভার কনফিগারেশনে সেট করা আছে।' };
  }
  const s = await loadState();
  if (s.adminPasswordHash) {
    return { ok: false, error: 'অ্যাডমিন পাসওয়ার্ড আগেই সেট করা হয়েছে।' };
  }
  if (password.length < 6 || password.length > 128) {
    return { ok: false, error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }
  s.adminPasswordHash = hashPassword(password);
  await saveState(s);
  return { ok: true };
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  const envPw = process.env.ADMIN_PASSWORD?.trim();
  if (envPw && envPw.length > 0) {
    return verifyConstantTimeString(password, envPw);
  }
  const s = await loadState();
  if (!s.adminPasswordHash) return false;
  return verifyScrypt(password, s.adminPasswordHash);
}

export async function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  if (isEnvPasswordActive()) {
    return {
      ok: false,
      error: 'ADMIN_PASSWORD এনভায়রনমেন্ট ভেরিয়েবল থেকে নিয়ন্ত্রিত হচ্ছে; সেখান থেকেই পরিবর্তন করুন।',
    };
  }
  if (!(await verifyAdminPassword(currentPassword))) {
    return { ok: false, error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' };
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    return { ok: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }
  const s = await loadState();
  s.adminPasswordHash = hashPassword(newPassword);
  await saveState(s);
  return { ok: true };
}

interface TokenPayload {
  sub: 'admin';
  jti: string;
  exp: number;
}

export function issueAdminToken(): string {
  const payload: TokenPayload = {
    sub: 'admin',
    jti: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAdminToken(token: string | undefined): TokenPayload | null {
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
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (payload.sub !== 'admin' || typeof payload.jti !== 'string' || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revokeAdminToken(token: string | undefined): void {
  const payload = verifyAdminToken(token);
  if (!payload) return;
  revokedTokens.set(payload.jti, payload.exp);
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp < now) revokedTokens.delete(jti);
  }
}

export function isValidUploadFilename(name: string): boolean {
  return /^[0-9a-f]{32}\.(png|jpg|webp|gif)$/.test(name);
}

const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/;

function isValidTeamLogoValue(value: string): boolean {
  return isValidUploadFilename(value) || IMAGE_DATA_URL_RE.test(value);
}

function detectImageType(buf: Buffer): { ext: 'png' | 'jpg' | 'webp' | 'gif'; mime: string } | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // GIF: GIF87a or GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

export function validateImageDataUrl(
  dataUrl: string
):
  | { ok: true; buf: Buffer; ext: 'png' | 'jpg' | 'webp' | 'gif'; normalizedDataUrl: string }
  | { ok: false; error: string } {
  const match = IMAGE_DATA_URL_RE.exec(dataUrl.trim());
  if (!match) {
    return { ok: false, error: 'অনুগ্রহ করে PNG, JPG, WebP অথবা GIF ছবি আপলোড করুন।' };
  }
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > 2.5 * 1024 * 1024) {
    return { ok: false, error: 'ছবির আকার ২.৫ মেগাবাইটের কম হতে হবে।' };
  }
  const detected = detectImageType(buf);
  if (!detected) {
    return { ok: false, error: 'অবৈধ বা অসমর্থিত ইমেজ ফাইল।' };
  }
  return {
    ok: true,
    buf,
    ext: detected.ext,
    normalizedDataUrl: `data:${detected.mime};base64,${buf.toString('base64')}`,
  };
}

export function saveUploadedImage(dataUrl: string): { ok: true; filename: string } | { ok: false; error: string } {
  const validated = validateImageDataUrl(dataUrl);
  if (!validated.ok) return validated;
  ensureDirs();
  const filename = `${crypto.randomBytes(16).toString('hex')}.${validated.ext}`;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) {
    return { ok: false, error: 'ফাইল সংরক্ষণ করা যায়নি।' };
  }
  fs.writeFileSync(target, validated.buf);
  return { ok: true, filename };
}

function deleteUploadIfExists(filename: string | null): void {
  if (!filename || !isValidUploadFilename(filename)) return;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) return;
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // ignore cleanup failures
  }
}

export async function updateMatchRecord(
  matchNo: number,
  record: MatchRecord | null
): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  if (!MATCH_DEFS[matchNo]) {
    return { ok: false, error: 'অবৈধ ম্যাচ নম্বর।' };
  }
  const s = await loadState();
  const defs = s.matchDefs ?? MATCH_DEFS;
  const beforeWinner = getWinnerTeamId(matchNo, s.matches, defs);

  if (record === null) {
    delete s.matches[matchNo];
  } else {
    const resolved = resolveMatchTeams(matchNo, s.matches, new Set(), defs);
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

    s.matches[matchNo] = {
      sa,
      sb,
      pa: sa === sb ? pa : null,
      pb: sa === sb ? pb : null,
      done,
      w: sa === sb ? w : null,
    };
  }

  const afterWinner = getWinnerTeamId(matchNo, s.matches, defs);
  if (beforeWinner !== afterWinner) {
    let next = NEXT_MATCH[matchNo];
    while (next) {
      if (s.matches[next]) {
        delete s.matches[next];
      }
      next = NEXT_MATCH[next];
    }
  }

  await saveState(s);
  return { ok: true, state: toPublicState(s) };
}

export async function updateMatchup(
  matchNo: number,
  sourceA: MatchSource,
  sourceB: MatchSource
): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  if (!MATCH_DEFS[matchNo]) {
    return { ok: false, error: 'অবৈধ ম্যাচ নম্বর।' };
  }
  const s = await loadState();
  const isValidSource = (src: MatchSource): boolean => {
    if (typeof src === 'string') return Boolean(s.teams[src]);
    if (src && typeof src === 'object' && typeof src.w === 'number') {
      return Boolean(MATCH_DEFS[src.w]) && src.w !== matchNo;
    }
    return false;
  };
  if (!isValidSource(sourceA) || !isValidSource(sourceB)) {
    return { ok: false, error: 'অবৈধ দল বা ম্যাচ নির্বাচন।' };
  }
  if (JSON.stringify(sourceA) === JSON.stringify(sourceB)) {
    return { ok: false, error: 'একই দল নিজের বিপক্ষে খেলতে পারবে না।' };
  }
  const nextDefs: Record<number, [MatchSource, MatchSource]> = {
    ...(s.matchDefs ?? structuredClone(MATCH_DEFS)),
    [matchNo]: [sourceA, sourceB],
  };
  s.matchDefs = nextDefs;
  delete s.matches[matchNo];
  let next = NEXT_MATCH[matchNo];
  while (next) {
    delete s.matches[next];
    next = NEXT_MATCH[next];
  }
  await saveState(s);
  return { ok: true, state: toPublicState(s) };
}

export async function resetAllMatches(): Promise<PublicTournamentState> {
  const s = await loadState();
  s.matches = {};
  await saveState(s);
  return toPublicState(s);
}

export async function updateTeamInfo(
  teamId: string,
  patch: { name?: string; short?: string; hue?: number }
): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  const s = await loadState();
  const team = s.teams[teamId];
  if (!team) {
    return { ok: false, error: 'দলটি পাওয়া যায়নি।' };
  }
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
  await saveState(s);
  return { ok: true, state: toPublicState(s) };
}

export async function setTeamLogo(
  teamId: string,
  dataUrl: string
): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  const s = await loadState();
  const team = s.teams[teamId];
  if (!team) {
    return { ok: false, error: 'দলটি পাওয়া যায়নি।' };
  }
  const validated = validateImageDataUrl(dataUrl);
  if (!validated.ok) return validated;
  const old = team.logo;
  team.logo = validated.normalizedDataUrl;
  await saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: toPublicState(s) };
}

export async function removeTeamLogo(
  teamId: string
): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  const s = await loadState();
  const team = s.teams[teamId];
  if (!team) {
    return { ok: false, error: 'দলটি পাওয়া যায়নি।' };
  }
  const old = team.logo;
  team.logo = null;
  await saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: toPublicState(s) };
}

function storeMediaValue(
  dataUrl: string
): { ok: true; value: string } | { ok: false; error: string } {
  if (isPersistentKvEnabled() || process.env.VERCEL) {
    const validated = validateImageDataUrl(dataUrl);
    if (!validated.ok) return validated;
    return { ok: true, value: validated.normalizedDataUrl };
  }
  const uploaded = saveUploadedImage(dataUrl);
  if (!uploaded.ok) return uploaded;
  return { ok: true, value: uploaded.filename };
}

export async function setBannerImage(
  dataUrl: string
): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  const s = await loadState();
  const stored = storeMediaValue(dataUrl);
  if (!stored.ok) return stored;
  const old = s.bannerId;
  s.bannerId = stored.value;
  await saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: toPublicState(s) };
}

export async function removeBannerImage(): Promise<PublicTournamentState> {
  const s = await loadState();
  const old = s.bannerId;
  s.bannerId = null;
  await saveState(s);
  deleteUploadIfExists(old);
  return toPublicState(s);
}

export async function setTrophyImage(
  dataUrl: string
): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  const s = await loadState();
  const stored = storeMediaValue(dataUrl);
  if (!stored.ok) return stored;
  const old = s.trophyId;
  s.trophyId = stored.value;
  await saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: toPublicState(s) };
}

export async function removeTrophyImage(): Promise<PublicTournamentState> {
  const s = await loadState();
  const old = s.trophyId;
  s.trophyId = null;
  await saveState(s);
  deleteUploadIfExists(old);
  return toPublicState(s);
}

export async function setNavbarLogoImage(
  dataUrl: string
): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  const s = await loadState();
  const stored = storeMediaValue(dataUrl);
  if (!stored.ok) return stored;
  const old = s.logoId;
  s.logoId = stored.value;
  await saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: toPublicState(s) };
}

export async function removeNavbarLogoImage(): Promise<PublicTournamentState> {
  const s = await loadState();
  const old = s.logoId;
  s.logoId = null;
  await saveState(s);
  deleteUploadIfExists(old);
  return toPublicState(s);
}

export async function updateTournamentSettingsAndSchedule(input: {
  settings?: Partial<TournamentSettings>;
  schedule?: ScheduleDay[];
}): Promise<{ ok: true; state: PublicTournamentState } | { ok: false; error: string }> {
  const s = await loadState();
  if (input.settings) {
    const clean = (v: unknown, fallback: string, maxLen: number): string => {
      if (typeof v !== 'string') return fallback;
      const t = v.trim();
      return t.length > 0 && t.length <= maxLen ? t : fallback;
    };
    s.settings = {
      titleLine1: clean(input.settings.titleLine1, s.settings.titleLine1, 80),
      titleLine2: clean(input.settings.titleLine2, s.settings.titleLine2, 80),
      subtitle: clean(input.settings.subtitle, s.settings.subtitle, 120),
      venue: clean(input.settings.venue, s.settings.venue, 120),
    };
  }
  if (Array.isArray(input.schedule)) {
    const sanitized: ScheduleDay[] = [];
    for (let i = 0; i < input.schedule.length && i < 20; i++) {
      const d: ScheduleDay | undefined = input.schedule[i];
      if (!d || typeof d !== 'object') continue;
      const date = typeof d.date === 'string' ? d.date.trim().slice(0, 40) : '';
      const weekday = typeof d.weekday === 'string' ? d.weekday.trim().slice(0, 30) : '';
      if (!date) continue;
      const slots: { matchNo: number; time: string; venue?: string; stage?: string }[] = [];
      if (Array.isArray(d.matches)) {
        for (const slot of d.matches as Array<{
          matchNo?: unknown;
          time?: unknown;
          venue?: unknown;
          stage?: unknown;
        }>) {
          if (!slot || typeof slot !== 'object') continue;
          const no = Number(slot.matchNo);
          const time = typeof slot.time === 'string' ? slot.time.trim().slice(0, 30) : '';
          const venue = typeof slot.venue === 'string' ? slot.venue.trim().slice(0, 120) : '';
          const stage = typeof slot.stage === 'string' ? slot.stage.trim().slice(0, 60) : '';
          if (MATCH_DEFS[no] && time) {
            slots.push({
              matchNo: no,
              time,
              ...(venue ? { venue } : {}),
              ...(stage ? { stage } : {}),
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
    s.schedule = sanitized;
  }
  await saveState(s);
  return { ok: true, state: toPublicState(s) };
}
