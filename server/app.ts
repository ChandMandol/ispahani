import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { DynamicTournamentState, PublicTournamentState, UserProfile } from '../src/types/tournament.ts';
import {
  addDynamicMatchEvent,
  addDynamicTeamPlayer,
  addTournamentModerator,
  adminDeleteTournament,
  adminDeleteUser,
  changeUserPassword,
  createDynamicTournament,
  deleteDynamicMatch,
  deleteDynamicTournament,
  getDynamicTournamentBySlug,
  getGoogleClientId,
  getSuperAdminOverview,
  listTournaments,
  loginUser,
  loginWithGoogle,
  removeDynamicMatchEvent,
  removeDynamicTeamPlayer,
  removeTournamentModerator,
  setDynamicMatchLineup,
  setDynamicMatchMotm,
  setDynamicMatchPeriod,
  setDynamicMedia,
  setDynamicTeamLogo,
  setInitialUserPassword,
  startDynamicMatch,
  togglePauseDynamicMatch,
  updateDynamicMatch,
  updateDynamicMatchInfo,
  updateDynamicMatchup,
  updateDynamicSettings,
  updateDynamicTeam,
  updateDynamicTeamPlayer,
  updateUserProfile,
  verifyActiveUserToken,
} from './dynamicStore.ts';
import {
  UPLOADS_DIR,
  changeAdminPassword,
  claimAdminPassword,
  getPublicState,
  isEnvPasswordActive,
  isEnvPasswordRequired,
  isValidUploadFilename,
  issueAdminToken,
  needsAdminSetup,
  removeBannerImage,
  removeNavbarLogoImage,
  removeTeamLogo,
  removeTrophyImage,
  resetAllMatches,
  revokeAdminToken,
  setBannerImage,
  setNavbarLogoImage,
  setTeamLogo,
  setTrophyImage,
  updateMatchRecord,
  updateMatchup,
  updateTeamInfo,
  updateTournamentSettingsAndSchedule,
  verifyAdminPassword,
  verifyAdminToken,
} from './store.ts';

const isProd = process.env.NODE_ENV === 'production';

// Rate limit auth attempts per IP
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 12;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  if (loginAttempts.size > 5000) {
    for (const [k, v] of loginAttempts.entries()) {
      if (now > v.resetAt) loginAttempts.delete(k);
    }
  }
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX_ATTEMPTS) return false;
  entry.count += 1;
  return true;
}

// SSE live broadcast clients
const sseClients = new Set<express.Response>();

// Active live viewer presence tracking (TTL = 4s for 1s heartbeat intervals)
const activeVisitors = new Map<string, number>();
const VISITOR_TTL_MS = 4000;
const VISITOR_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

function pruneVisitors(now: number): void {
  for (const [id, lastSeen] of activeVisitors.entries()) {
    if (now - lastSeen > VISITOR_TTL_MS) {
      activeVisitors.delete(id);
    }
  }
}

function broadcastState(state: PublicTournamentState): void {
  const payload = `event: tournament\ndata: ${JSON.stringify(state)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

type StateMutationResult =
  | { ok: true; state: PublicTournamentState }
  | { ok: false; error: string };

function sendMutationResult(res: express.Response, result: StateMutationResult): void {
  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }
  broadcastState(result.state);
  res.json(result.state);
}

function extractBearerToken(req: express.Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
  return authHeader.slice(7).trim();
}

function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const token = extractBearerToken(req);
  const verified = verifyAdminToken(token);
  if (!verified) {
    res.status(401).json({ error: 'অননুমোদিত প্রবেশ। অনুগ্রহ করে অ্যাডমিন লগইন করুন।' });
    return;
  }
  next();
}

async function getRequestUser(req: express.Request): Promise<UserProfile | null> {
  return verifyActiveUserToken(extractBearerToken(req));
}

async function requireReadyUser(
  req: express.Request,
  res: express.Response
): Promise<UserProfile | null> {
  const user = await getRequestUser(req);
  if (!user) {
    res.status(401).json({ error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' });
    return null;
  }
  if (user.needsPasswordSetup) {
    res.status(403).json({ error: 'প্রথমে আপনার অ্যাকাউন্টের পাসওয়ার্ড সেট করুন।' });
    return null;
  }
  return user;
}

function sendDynamicResult(
  res: express.Response,
  result: { ok: true; tournament: DynamicTournamentState } | { ok: false; error: string }
): void {
  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json(result.tournament);
}

export function createApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      (origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin === 'capacitor://localhost' ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:'))
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Public JSON body parser (4MB cap to allow validated base64 image uploads on admin endpoints)
  app.use('/api', express.json({ limit: '4mb' }));

  // ---- Public API ----
  app.get('/api/tournament', async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await getPublicState());
    } catch {
      res.status(500).json({ error: 'সার্ভার থেকে তথ্য লোড করা যায়নি।' });
    }
  });

  app.get('/api/presence', (_req, res) => {
    pruneVisitors(Date.now());
    res.setHeader('Cache-Control', 'no-store');
    res.json({ count: activeVisitors.size });
  });

  app.post('/api/presence', (req, res) => {
    const now = Date.now();
    pruneVisitors(now);
    const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    if (VISITOR_ID_RE.test(id) && (activeVisitors.has(id) || activeVisitors.size < 50000)) {
      activeVisitors.set(id, now);
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ count: Math.max(1, activeVisitors.size) });
  });

  app.post('/api/presence/leave', express.text({ type: '*/*', limit: '4kb' }), (req, res) => {
    let id = '';
    if (typeof req.body === 'string') {
      try {
        const parsed = JSON.parse(req.body) as { id?: unknown };
        if (typeof parsed?.id === 'string') id = parsed.id.trim();
      } catch {
        id = req.body.trim();
      }
    } else if (req.body && typeof req.body === 'object' && typeof req.body.id === 'string') {
      id = req.body.id.trim();
    }
    if (VISITOR_ID_RE.test(id)) {
      activeVisitors.delete(id);
    }
    res.status(204).end();
  });

  app.get('/api/events', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const initial = await getPublicState();
      res.write(`event: tournament\ndata: ${JSON.stringify(initial)}\n\n`);
    } catch {
      // ignore initial write error if client closed early
    }
    sseClients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.get('/api/uploads/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!isValidUploadFilename(filename)) {
      res.status(404).end();
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });

  // ---- Admin Auth API ----
  app.get('/api/admin/auth/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req);
    const authenticated = Boolean(verifyAdminToken(token));
    res.json({
      needsSetup: await needsAdminSetup(),
      authenticated,
      envManaged: isEnvPasswordActive(),
      envRequired: isEnvPasswordRequired(),
    });
  });

  app.post('/api/admin/auth/claim', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = await claimAdminPassword(password);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const token = issueAdminToken();
    res.json({
      token,
      needsSetup: false,
      authenticated: true,
      envManaged: isEnvPasswordActive(),
      envRequired: false,
    });
  });

  app.post('/api/admin/auth/login', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    if (isEnvPasswordRequired()) {
      res.status(503).json({ error: 'Vercel Environment Variables-এ ADMIN_PASSWORD সেট করা হয়নি।' });
      return;
    }
    if (await needsAdminSetup()) {
      res.status(409).json({ error: 'প্রথমে অ্যাডমিন পাসওয়ার্ড সেট করুন।' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!(await verifyAdminPassword(password))) {
      res.status(401).json({ error: 'ভুল পাসওয়ার্ড। আবার চেষ্টা করুন।' });
      return;
    }
    const token = issueAdminToken();
    res.json({ token, needsSetup: false, authenticated: true, envManaged: isEnvPasswordActive() });
  });

  app.post('/api/admin/auth/logout', (req, res) => {
    revokeAdminToken(extractBearerToken(req));
    res.json({ ok: true });
  });

  app.post('/api/admin/auth/change-password', requireAdmin, async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const result = await changeAdminPassword(currentPassword, newPassword);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Protected Admin Mutations ----
  app.put('/api/admin/matches/:no', requireAdmin, async (req, res) => {
    const matchNo = Number(req.params.no);
    const body = req.body;
    if (body === null || body?.reset === true) {
      sendMutationResult(res, await updateMatchRecord(matchNo, null));
      return;
    }

    const sa = typeof body?.sa === 'number' && Number.isFinite(body.sa) ? body.sa : null;
    const sb = typeof body?.sb === 'number' && Number.isFinite(body.sb) ? body.sb : null;
    const pa = typeof body?.pa === 'number' && Number.isFinite(body.pa) ? body.pa : null;
    const pb = typeof body?.pb === 'number' && Number.isFinite(body.pb) ? body.pb : null;
    const done = Boolean(body?.done);
    const w = body?.w === 0 || body?.w === 1 ? body.w : null;

    sendMutationResult(res, await updateMatchRecord(matchNo, { sa, sb, pa, pb, done, w }));
  });

  app.put('/api/admin/matches/:no/matchup', requireAdmin, async (req, res) => {
    const matchNo = Number(req.params.no);
    sendMutationResult(res, await updateMatchup(matchNo, req.body?.sourceA, req.body?.sourceB));
  });

  app.post('/api/admin/reset-matches', requireAdmin, async (_req, res) => {
    const state = await resetAllMatches();
    broadcastState(state);
    res.json(state);
  });

  app.put('/api/admin/teams/:id', requireAdmin, async (req, res) => {
    sendMutationResult(
      res,
      await updateTeamInfo(req.params.id, {
        name: req.body?.name,
        short: req.body?.short,
        hue: typeof req.body?.hue === 'number' ? req.body.hue : undefined,
      })
    );
  });

  app.post('/api/admin/teams/:id/logo', requireAdmin, async (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    sendMutationResult(res, await setTeamLogo(req.params.id, dataUrl));
  });

  app.delete('/api/admin/teams/:id/logo', requireAdmin, async (req, res) => {
    sendMutationResult(res, await removeTeamLogo(req.params.id));
  });

  app.post('/api/admin/banner', requireAdmin, async (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    sendMutationResult(res, await setBannerImage(dataUrl));
  });

  app.delete('/api/admin/banner', requireAdmin, async (_req, res) => {
    const state = await removeBannerImage();
    broadcastState(state);
    res.json(state);
  });

  app.post('/api/admin/trophy', requireAdmin, async (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    sendMutationResult(res, await setTrophyImage(dataUrl));
  });

  app.delete('/api/admin/trophy', requireAdmin, async (_req, res) => {
    const state = await removeTrophyImage();
    broadcastState(state);
    res.json(state);
  });

  app.post('/api/admin/logo', requireAdmin, async (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    sendMutationResult(res, await setNavbarLogoImage(dataUrl));
  });

  app.delete('/api/admin/logo', requireAdmin, async (_req, res) => {
    const state = await removeNavbarLogoImage();
    broadcastState(state);
    res.json(state);
  });

  app.put('/api/admin/settings', requireAdmin, async (req, res) => {
    sendMutationResult(
      res,
      await updateTournamentSettingsAndSchedule({
        settings: req.body?.settings,
        schedule: req.body?.schedule,
      })
    );
  });

  // ---- KhelaLive Super Admin API ----
  app.get('/api/admin/super/overview', requireAdmin, async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await getSuperAdminOverview());
    } catch {
      res.status(500).json({ error: 'সুপার অ্যাডমিন তথ্য লোড করা যায়নি।' });
    }
  });

  app.delete('/api/admin/super/users/:id', requireAdmin, async (req, res) => {
    const result = await adminDeleteUser(req.params.id);
    if ('error' in result) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/admin/super/tournaments/:slug', requireAdmin, async (req, res) => {
    const result = await adminDeleteTournament(req.params.slug);
    if ('error' in result) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  // ---- User Accounts & Dynamic Multi-Tournament API ----
  app.get('/api/auth/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: await getRequestUser(req), googleClientId: getGoogleClientId() || null });
  });

  app.post('/api/auth/google', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    try {
      const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
      const result = await loginWithGoogle(credential);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ user: result.user, token: result.token });
    } catch (err) {
      console.error('Google login error:', err);
      res.status(500).json({ error: 'Google লগইন সম্পন্ন করা যায়নি।' });
    }
  });

  app.get('/api/auth/google/oauth', (req, res) => {
    const clientId = getGoogleClientId();
    if (!clientId) {
      res.status(500).send('GOOGLE_CLIENT_ID কনফিগার করা নেই।');
      return;
    }
    const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
    const host = req.headers.host || 'khelalive24.vercel.app';
    const redirectUri = `${proto}://${host}/api/auth/google/callback`;
    const isApp = req.query.app === '1';
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      prompt: 'select_account',
      state: isApp ? 'app' : 'web',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateParam = typeof req.query.state === 'string' ? req.query.state : 'web';
    const isApp = stateParam === 'app';
    const clientId = getGoogleClientId();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
    if (!code || !clientId || !clientSecret) {
      const errUrl = isApp
        ? 'com.khelalive.app://auth?error=missing_config'
        : '/login?gerror=missing_config';
      res.redirect(errUrl);
      return;
    }
    const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
    const host = req.headers.host || 'khelalive24.vercel.app';
    const redirectUri = `${proto}://${host}/api/auth/google/callback`;
    try {
      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
      });
      const tokenData = (await tokenResp.json()) as { id_token?: string };
      if (!tokenResp.ok || !tokenData.id_token) {
        res.redirect(isApp ? 'com.khelalive.app://auth?error=token_failed' : '/login?gerror=1');
        return;
      }
      const result = await loginWithGoogle(tokenData.id_token);
      if (!result.ok) {
        res.redirect(isApp ? 'com.khelalive.app://auth?error=auth_failed' : '/login?gerror=1');
        return;
      }
      if (isApp) {
        res.redirect(`com.khelalive.app://auth?token=${encodeURIComponent(result.token)}`);
      } else {
        res.redirect(`/login?gtoken=${encodeURIComponent(result.token)}`);
      }
    } catch {
      res.redirect(isApp ? 'com.khelalive.app://auth?error=server_error' : '/login?gerror=1');
    }
  });

  app.put('/api/auth/profile', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const result = await updateUserProfile(
      user.id,
      typeof req.body?.name === 'string' ? req.body.name : ''
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ user: result.user, token: result.token });
  });

  app.post('/api/auth/change-password', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const result = await changeUserPassword(
      user.id,
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '',
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : ''
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/set-initial-password', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    const user = await getRequestUser(req);
    if (!user) {
      res.status(401).json({ error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' });
      return;
    }
    const result = await setInitialUserPassword(
      user.id,
      typeof req.body?.password === 'string' ? req.body.password : '',
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : ''
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ user: result.user, token: result.token });
  });

  app.post('/api/auth/register', (_req, res) => {
    res.status(403).json({
      error: 'ম্যানুয়াল রেজিস্ট্রেশন বন্ধ আছে। অনুগ্রহ করে Google দিয়ে সাইন ইন করুন।',
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    try {
      const result = await loginUser({
        email: typeof req.body?.email === 'string' ? req.body.email : '',
        password: typeof req.body?.password === 'string' ? req.body.password : '',
      });
      if ('error' in result) {
        res.status(401).json({ error: result.error });
        return;
      }
      res.json({ user: result.user, token: result.token });
    } catch {
      res.status(500).json({ error: 'লগইন করা যায়নি।' });
    }
  });

  app.get('/api/tournaments', async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ tournaments: await listTournaments() });
    } catch {
      res.status(500).json({ error: 'টুর্নামেন্ট তালিকা লোড করা যায়নি।' });
    }
  });

  app.get('/api/my/tournaments', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ tournaments: await listTournaments(user.id) });
    } catch {
      res.status(500).json({ error: 'আপনার টুর্নামেন্ট লোড করা যায়নি।' });
    }
  });

  app.post('/api/tournaments', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    try {
      const result = await createDynamicTournament(user, {
        title: typeof req.body?.title === 'string' ? req.body.title : '',
        subtitle: typeof req.body?.subtitle === 'string' ? req.body.subtitle : '',
        venue: typeof req.body?.venue === 'string' ? req.body.venue : '',
        teamCount: Number(req.body?.teamCount),
        teamNames: Array.isArray(req.body?.teamNames) ? req.body.teamNames : undefined,
        teamGroupIndices: Array.isArray(req.body?.teamGroupIndices)
          ? req.body.teamGroupIndices.map((x: unknown) => Number(x))
          : undefined,
        format: req.body?.format === 'group_knockout' ? 'group_knockout' : 'knockout',
        groupCount: req.body?.groupCount !== undefined ? Number(req.body.groupCount) : undefined,
        qualifiersPerGroup:
          req.body?.qualifiersPerGroup !== undefined
            ? Number(req.body.qualifiersPerGroup)
            : undefined,
        legsPerMatchup: req.body?.legsPerMatchup === 2 ? 2 : 1,
        winPoints: req.body?.winPoints !== undefined ? Number(req.body.winPoints) : undefined,
        drawPoints: req.body?.drawPoints !== undefined ? Number(req.body.drawPoints) : undefined,
        lossPoints: req.body?.lossPoints !== undefined ? Number(req.body.lossPoints) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.status(201).json(result.tournament);
    } catch {
      res.status(500).json({ error: 'টুর্নামেন্ট তৈরি করা যায়নি।' });
    }
  });

  app.get('/api/tournaments/:slug', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const tournament = await getDynamicTournamentBySlug(req.params.slug);
      if (!tournament) {
        res.status(404).json({ error: 'টুর্নামেন্ট পাওয়া যায়নি।' });
        return;
      }
      res.json(tournament);
    } catch {
      res.status(500).json({ error: 'টুর্নামেন্ট লোড করা যায়নি।' });
    }
  });

  app.delete('/api/tournaments/:slug', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const result = await deleteDynamicTournament(req.params.slug, user.id);
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.put('/api/tournaments/:slug/matches/:no', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    const body = req.body;
    if (body === null || body?.reset === true) {
      sendDynamicResult(res, await updateDynamicMatch(req.params.slug, user.id, matchNo, null));
      return;
    }
    const sa = typeof body?.sa === 'number' && Number.isFinite(body.sa) ? body.sa : null;
    const sb = typeof body?.sb === 'number' && Number.isFinite(body.sb) ? body.sb : null;
    const pa = typeof body?.pa === 'number' && Number.isFinite(body.pa) ? body.pa : null;
    const pb = typeof body?.pb === 'number' && Number.isFinite(body.pb) ? body.pb : null;
    const done = Boolean(body?.done);
    const w = body?.w === 0 || body?.w === 1 ? body.w : null;

    sendDynamicResult(
      res,
      await updateDynamicMatch(req.params.slug, user.id, matchNo, { sa, sb, pa, pb, done, w })
    );
  });

  app.put('/api/tournaments/:slug/matches/:no/matchup', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    sendDynamicResult(
      res,
      await updateDynamicMatchup(
        req.params.slug,
        user.id,
        matchNo,
        req.body?.sourceA,
        req.body?.sourceB
      )
    );
  });

  app.delete('/api/tournaments/:slug/matches/:no', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    sendDynamicResult(res, await deleteDynamicMatch(req.params.slug, user.id, matchNo));
  });

  app.put('/api/tournaments/:slug/matches/:no/info', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    sendDynamicResult(
      res,
      await updateDynamicMatchInfo(req.params.slug, user.id, matchNo, {
        date: req.body?.date,
        time: req.body?.time,
        venue: req.body?.venue,
      })
    );
  });

  app.put('/api/tournaments/:slug/teams/:id', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    sendDynamicResult(
      res,
      await updateDynamicTeam(req.params.slug, user.id, req.params.id, {
        name: req.body?.name,
        short: req.body?.short,
        hue: typeof req.body?.hue === 'number' ? req.body.hue : undefined,
      })
    );
  });

  app.post('/api/tournaments/:slug/teams/:id/logo', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    sendDynamicResult(res, await setDynamicTeamLogo(req.params.slug, user.id, req.params.id, dataUrl));
  });

  app.delete('/api/tournaments/:slug/teams/:id/logo', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    sendDynamicResult(res, await setDynamicTeamLogo(req.params.slug, user.id, req.params.id, null));
  });

  app.post('/api/tournaments/:slug/teams/:id/players', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    sendDynamicResult(
      res,
      await addDynamicTeamPlayer(req.params.slug, user.id, req.params.id, {
        name: typeof req.body?.name === 'string' ? req.body.name : '',
        jerseyNo: Number(req.body?.jerseyNo),
        position: req.body?.position,
      })
    );
  });

  app.put('/api/tournaments/:slug/teams/:id/players/:playerId', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    sendDynamicResult(
      res,
      await updateDynamicTeamPlayer(
        req.params.slug,
        user.id,
        req.params.id,
        req.params.playerId,
        {
          name: typeof req.body?.name === 'string' ? req.body.name : undefined,
          jerseyNo: req.body?.jerseyNo !== undefined ? Number(req.body.jerseyNo) : undefined,
          position: req.body?.position,
        }
      )
    );
  });

  app.delete('/api/tournaments/:slug/teams/:id/players/:playerId', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    sendDynamicResult(
      res,
      await removeDynamicTeamPlayer(
        req.params.slug,
        user.id,
        req.params.id,
        req.params.playerId
      )
    );
  });

  app.post('/api/tournaments/:slug/matches/:no/start', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    sendDynamicResult(
      res,
      await startDynamicMatch(req.params.slug, user.id, matchNo, {
        lineupA: Array.isArray(req.body?.lineupA) ? req.body.lineupA : undefined,
        lineupB: Array.isArray(req.body?.lineupB) ? req.body.lineupB : undefined,
      })
    );
  });

  app.post('/api/tournaments/:slug/matches/:no/pause', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    sendDynamicResult(
      res,
      await togglePauseDynamicMatch(req.params.slug, user.id, matchNo, Boolean(req.body?.paused))
    );
  });

  app.post('/api/tournaments/:slug/matches/:no/period', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const period = req.body?.period;
    if (
      period !== '1H' &&
      period !== 'HT' &&
      period !== '2H' &&
      period !== 'FT' &&
      period !== 'ET1' &&
      period !== 'ET_HT' &&
      period !== 'ET2' &&
      period !== 'PEN'
    ) {
      res.status(400).json({ error: 'অবৈধ পিরিয়ড।' });
      return;
    }
    const matchNo = Number(req.params.no);
    sendDynamicResult(res, await setDynamicMatchPeriod(req.params.slug, user.id, matchNo, period));
  });

  app.put('/api/tournaments/:slug/matches/:no/lineup', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    sendDynamicResult(
      res,
      await setDynamicMatchLineup(req.params.slug, user.id, matchNo, {
        lineupA: Array.isArray(req.body?.lineupA) ? req.body.lineupA : undefined,
        lineupB: Array.isArray(req.body?.lineupB) ? req.body.lineupB : undefined,
      })
    );
  });

  app.post('/api/tournaments/:slug/matches/:no/events', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    const type = req.body?.type;
    if (type !== 'goal' && type !== 'yellow' && type !== 'red' && type !== 'sub') {
      res.status(400).json({ error: 'অবৈধ ইভেন্ট টাইপ।' });
      return;
    }
    sendDynamicResult(
      res,
      await addDynamicMatchEvent(req.params.slug, user.id, matchNo, {
        type,
        teamId: typeof req.body?.teamId === 'string' ? req.body.teamId : '',
        minute: Number(req.body?.minute),
        playerId: typeof req.body?.playerId === 'string' ? req.body.playerId : '',
        inPlayerId: typeof req.body?.inPlayerId === 'string' ? req.body.inPlayerId : undefined,
        assistPlayerId:
          typeof req.body?.assistPlayerId === 'string' ? req.body.assistPlayerId : undefined,
      })
    );
  });

  app.put('/api/tournaments/:slug/matches/:no/motm', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    const teamId = typeof req.body?.teamId === 'string' ? req.body.teamId : '';
    const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : '';
    const motm = teamId && playerId ? { teamId, playerId } : null;
    sendDynamicResult(
      res,
      await setDynamicMatchMotm(req.params.slug, user.id, matchNo, motm)
    );
  });

  app.post('/api/tournaments/:slug/moderators', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    sendDynamicResult(res, await addTournamentModerator(req.params.slug, user.id, email));
  });

  app.delete('/api/tournaments/:slug/moderators/:modId', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    sendDynamicResult(
      res,
      await removeTournamentModerator(req.params.slug, user.id, req.params.modId)
    );
  });

  app.delete('/api/tournaments/:slug/matches/:no/events/:eventId', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const matchNo = Number(req.params.no);
    sendDynamicResult(
      res,
      await removeDynamicMatchEvent(req.params.slug, user.id, matchNo, req.params.eventId)
    );
  });

  app.put('/api/tournaments/:slug/settings', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    sendDynamicResult(
      res,
      await updateDynamicSettings(req.params.slug, user.id, {
        title: req.body?.title,
        subtitle: req.body?.subtitle,
        venue: req.body?.venue,
        venues: Array.isArray(req.body?.venues) ? req.body.venues : undefined,
        halfMinutes:
          typeof req.body?.halfMinutes === 'number' ? req.body.halfMinutes : undefined,
        etHalfMinutes:
          typeof req.body?.etHalfMinutes === 'number' ? req.body.etHalfMinutes : undefined,
        schedule: req.body?.schedule,
      })
    );
  });

  app.post('/api/tournaments/:slug/media/:kind', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const kind = req.params.kind;
    if (kind !== 'banner' && kind !== 'trophy' && kind !== 'logo') {
      res.status(400).json({ error: 'অবৈধ মিডিয়া টাইপ।' });
      return;
    }
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    sendDynamicResult(res, await setDynamicMedia(req.params.slug, user.id, kind, dataUrl));
  });

  app.delete('/api/tournaments/:slug/media/:kind', async (req, res) => {
    const user = await requireReadyUser(req, res);
    if (!user) return;
    const kind = req.params.kind;
    if (kind !== 'banner' && kind !== 'trophy' && kind !== 'logo') {
      res.status(400).json({ error: 'অবৈধ মিডিয়া টাইপ।' });
      return;
    }
    sendDynamicResult(res, await setDynamicMedia(req.params.slug, user.id, kind, null));
  });

  // Ensure SVG assets saved with a .png extension under /assets/aistudio render cleanly in <img>
  app.get('/assets/aistudio/:filename', (req, res, next) => {
    const filename = path.basename(req.params.filename || '');
    if (!filename || filename !== req.params.filename) {
      next();
      return;
    }
    const candidateDirs = isProd
      ? [
          path.resolve(process.cwd(), 'dist', 'assets', 'aistudio'),
          path.resolve(process.cwd(), 'public', 'assets', 'aistudio'),
        ]
      : [path.resolve(process.cwd(), 'public', 'assets', 'aistudio')];
    for (const dir of candidateDirs) {
      const fullPath = path.join(dir, filename);
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const head = fs
          .readFileSync(fullPath, { encoding: 'utf8', flag: 'r' })
          .slice(0, 256)
          .trimStart();
        if (head.startsWith('<?xml') || head.startsWith('<svg')) {
          res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.sendFile(fullPath);
          return;
        }
        break;
      }
    }
    next();
  });

  app.use(
    (
      err: { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res.status(413).json({ error: 'রিকোয়েস্টের আকার খুব বড়।' });
        return;
      }
      if (err?.type === 'entity.parse.failed' || err?.status === 400) {
        res.status(400).json({ error: 'অবৈধ JSON ডেটা।' });
        return;
      }
      res.status(500).json({ error: 'সার্ভারে অপ্রত্যাশিত সমস্যা হয়েছে।' });
    }
  );

  return app;
}
