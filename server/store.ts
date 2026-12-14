import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  MatchRecord,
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

const SESSION_SECRET =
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

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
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

function loadState(): StoredData {
  if (cachedState) return cachedState;
  ensureDirs();
  if (!fs.existsSync(DATA_FILE)) {
    cachedState = createDefaultState();
    saveState(cachedState);
    return cachedState;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredData>;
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
    cachedState = {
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
        typeof parsed.bannerId === 'string' && isValidUploadFilename(parsed.bannerId)
          ? parsed.bannerId
          : null,
      trophyId:
        typeof parsed.trophyId === 'string' && isValidUploadFilename(parsed.trophyId)
          ? parsed.trophyId
          : null,
      logoId:
        typeof parsed.logoId === 'string' && isValidUploadFilename(parsed.logoId)
          ? parsed.logoId
          : null,
      adminPasswordHash:
        typeof parsed.adminPasswordHash === 'string' && parsed.adminPasswordHash.includes(':')
          ? parsed.adminPasswordHash
          : null,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : def.updatedAt,
    };
    return cachedState;
  } catch {
    cachedState = createDefaultState();
    saveState(cachedState);
    return cachedState;
  }
}

function saveState(state: StoredData): void {
  ensureDirs();
  state.updatedAt = new Date().toISOString();
  const tmpFile = `${DATA_FILE}.tmp.${process.pid}`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
  cachedState = state;
}

export function getPublicState(): PublicTournamentState {
  const s = loadState();
  return {
    settings: structuredClone(s.settings),
    teams: structuredClone(s.teams),
    matches: structuredClone(s.matches),
    schedule: structuredClone(s.schedule),
    bannerId: s.bannerId,
    trophyId: s.trophyId,
    logoId: s.logoId,
    updatedAt: s.updatedAt,
  };
}

export function isEnvPasswordActive(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}

export function isEnvPasswordRequired(): boolean {
  return Boolean(process.env.VERCEL) && !isEnvPasswordActive();
}

export function needsAdminSetup(): boolean {
  if (isEnvPasswordActive() || isEnvPasswordRequired()) return false;
  const s = loadState();
  return !s.adminPasswordHash;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyScrypt(password: string, stored: string): boolean {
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

export function claimAdminPassword(password: string): { ok: boolean; error?: string } {
  if (isEnvPasswordRequired()) {
    return {
      ok: false,
      error: 'Vercel Environment Variables-এ ADMIN_PASSWORD সেট করে তারপর লগইন করুন।',
    };
  }
  if (isEnvPasswordActive()) {
    return { ok: false, error: 'অ্যাডমিন পাসওয়ার্ড ইতিমধ্যে সার্ভার কনফিগারেশনে সেট করা আছে।' };
  }
  const s = loadState();
  if (s.adminPasswordHash) {
    return { ok: false, error: 'অ্যাডমিন পাসওয়ার্ড আগেই সেট করা হয়েছে।' };
  }
  if (password.length < 6 || password.length > 128) {
    return { ok: false, error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }
  s.adminPasswordHash = hashPassword(password);
  saveState(s);
  return { ok: true };
}

export function verifyAdminPassword(password: string): boolean {
  const envPw = process.env.ADMIN_PASSWORD?.trim();
  if (envPw && envPw.length > 0) {
    return verifyConstantTimeString(password, envPw);
  }
  const s = loadState();
  if (!s.adminPasswordHash) return false;
  return verifyScrypt(password, s.adminPasswordHash);
}

export function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): { ok: boolean; error?: string } {
  if (isEnvPasswordActive()) {
    return {
      ok: false,
      error: 'ADMIN_PASSWORD এনভায়রনমেন্ট ভেরিয়েবল থেকে নিয়ন্ত্রিত হচ্ছে; সেখান থেকেই পরিবর্তন করুন।',
    };
  }
  if (!verifyAdminPassword(currentPassword)) {
    return { ok: false, error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' };
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    return { ok: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }
  const s = loadState();
  s.adminPasswordHash = hashPassword(newPassword);
  saveState(s);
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

function validateImageDataUrl(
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

export function updateMatchRecord(
  matchNo: number,
  record: MatchRecord | null
): { ok: true; state: PublicTournamentState } | { ok: false; error: string } {
  if (!MATCH_DEFS[matchNo]) {
    return { ok: false, error: 'অবৈধ ম্যাচ নম্বর।' };
  }
  const s = loadState();
  const beforeWinner = getWinnerTeamId(matchNo, s.matches);

  if (record === null) {
    delete s.matches[matchNo];
  } else {
    const resolved = resolveMatchTeams(matchNo, s.matches);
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

  const afterWinner = getWinnerTeamId(matchNo, s.matches);
  if (beforeWinner !== afterWinner) {
    let next = NEXT_MATCH[matchNo];
    while (next) {
      if (s.matches[next]) {
        delete s.matches[next];
      }
      next = NEXT_MATCH[next];
    }
  }

  saveState(s);
  return { ok: true, state: getPublicState() };
}

export function resetAllMatches(): PublicTournamentState {
  const s = loadState();
  s.matches = {};
  saveState(s);
  return getPublicState();
}

export function updateTeamInfo(
  teamId: string,
  patch: { name?: string; short?: string; hue?: number }
): { ok: true; state: PublicTournamentState } | { ok: false; error: string } {
  const s = loadState();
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
  saveState(s);
  return { ok: true, state: getPublicState() };
}

export function setTeamLogo(
  teamId: string,
  dataUrl: string
): { ok: true; state: PublicTournamentState } | { ok: false; error: string } {
  const s = loadState();
  const team = s.teams[teamId];
  if (!team) {
    return { ok: false, error: 'দলটি পাওয়া যায়নি।' };
  }
  const validated = validateImageDataUrl(dataUrl);
  if (!validated.ok) return validated;
  const old = team.logo;
  team.logo = validated.normalizedDataUrl;
  saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: getPublicState() };
}

export function removeTeamLogo(
  teamId: string
): { ok: true; state: PublicTournamentState } | { ok: false; error: string } {
  const s = loadState();
  const team = s.teams[teamId];
  if (!team) {
    return { ok: false, error: 'দলটি পাওয়া যায়নি।' };
  }
  const old = team.logo;
  team.logo = null;
  saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: getPublicState() };
}

export function setBannerImage(
  dataUrl: string
): { ok: true; state: PublicTournamentState } | { ok: false; error: string } {
  const s = loadState();
  const uploaded = saveUploadedImage(dataUrl);
  if (!uploaded.ok) return uploaded;
  const old = s.bannerId;
  s.bannerId = uploaded.filename;
  saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: getPublicState() };
}

export function removeBannerImage(): PublicTournamentState {
  const s = loadState();
  const old = s.bannerId;
  s.bannerId = null;
  saveState(s);
  deleteUploadIfExists(old);
  return getPublicState();
}

export function setTrophyImage(
  dataUrl: string
): { ok: true; state: PublicTournamentState } | { ok: false; error: string } {
  const s = loadState();
  const uploaded = saveUploadedImage(dataUrl);
  if (!uploaded.ok) return uploaded;
  const old = s.trophyId;
  s.trophyId = uploaded.filename;
  saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: getPublicState() };
}

export function removeTrophyImage(): PublicTournamentState {
  const s = loadState();
  const old = s.trophyId;
  s.trophyId = null;
  saveState(s);
  deleteUploadIfExists(old);
  return getPublicState();
}

export function setNavbarLogoImage(
  dataUrl: string
): { ok: true; state: PublicTournamentState } | { ok: false; error: string } {
  const s = loadState();
  const uploaded = saveUploadedImage(dataUrl);
  if (!uploaded.ok) return uploaded;
  const old = s.logoId;
  s.logoId = uploaded.filename;
  saveState(s);
  deleteUploadIfExists(old);
  return { ok: true, state: getPublicState() };
}

export function removeNavbarLogoImage(): PublicTournamentState {
  const s = loadState();
  const old = s.logoId;
  s.logoId = null;
  saveState(s);
  deleteUploadIfExists(old);
  return getPublicState();
}

export function updateTournamentSettingsAndSchedule(input: {
  settings?: Partial<TournamentSettings>;
  schedule?: ScheduleDay[];
}): { ok: true; state: PublicTournamentState } | { ok: false; error: string } {
  const s = loadState();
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
  saveState(s);
  return { ok: true, state: getPublicState() };
}
