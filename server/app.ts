import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { PublicTournamentState } from '../src/types/tournament.ts';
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

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Public JSON body parser (4MB cap to allow validated base64 image uploads on admin endpoints)
  app.use('/api', express.json({ limit: '4mb' }));

  // ---- Public API ----
  app.get('/api/tournament', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPublicState());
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

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const initial = getPublicState();
    res.write(`event: tournament\ndata: ${JSON.stringify(initial)}\n\n`);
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
  app.get('/api/admin/auth/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req);
    const authenticated = Boolean(verifyAdminToken(token));
    res.json({
      needsSetup: needsAdminSetup(),
      authenticated,
      envManaged: isEnvPasswordActive(),
      envRequired: isEnvPasswordRequired(),
    });
  });

  app.post('/api/admin/auth/claim', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = claimAdminPassword(password);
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

  app.post('/api/admin/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    if (isEnvPasswordRequired()) {
      res.status(503).json({ error: 'Vercel Environment Variables-এ ADMIN_PASSWORD সেট করা হয়নি।' });
      return;
    }
    if (needsAdminSetup()) {
      res.status(409).json({ error: 'প্রথমে অ্যাডমিন পাসওয়ার্ড সেট করুন।' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyAdminPassword(password)) {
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

  app.post('/api/admin/auth/change-password', requireAdmin, (req, res) => {
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const result = changeAdminPassword(currentPassword, newPassword);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Protected Admin Mutations ----
  app.put('/api/admin/matches/:no', requireAdmin, (req, res) => {
    const matchNo = Number(req.params.no);
    const body = req.body;
    if (body === null || body?.reset === true) {
      const result = updateMatchRecord(matchNo, null);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      broadcastState(result.state);
      res.json(result.state);
      return;
    }

    const sa = typeof body?.sa === 'number' && Number.isFinite(body.sa) ? body.sa : null;
    const sb = typeof body?.sb === 'number' && Number.isFinite(body.sb) ? body.sb : null;
    const pa = typeof body?.pa === 'number' && Number.isFinite(body.pa) ? body.pa : null;
    const pb = typeof body?.pb === 'number' && Number.isFinite(body.pb) ? body.pb : null;
    const done = Boolean(body?.done);
    const w = body?.w === 0 || body?.w === 1 ? body.w : null;

    const result = updateMatchRecord(matchNo, { sa, sb, pa, pb, done, w });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastState(result.state);
    res.json(result.state);
  });

  app.post('/api/admin/reset-matches', requireAdmin, (_req, res) => {
    const state = resetAllMatches();
    broadcastState(state);
    res.json(state);
  });

  app.put('/api/admin/teams/:id', requireAdmin, (req, res) => {
    const result = updateTeamInfo(req.params.id, {
      name: req.body?.name,
      short: req.body?.short,
      hue: typeof req.body?.hue === 'number' ? req.body.hue : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastState(result.state);
    res.json(result.state);
  });

  app.post('/api/admin/teams/:id/logo', requireAdmin, (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const result = setTeamLogo(req.params.id, dataUrl);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastState(result.state);
    res.json(result.state);
  });

  app.delete('/api/admin/teams/:id/logo', requireAdmin, (req, res) => {
    const result = removeTeamLogo(req.params.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastState(result.state);
    res.json(result.state);
  });

  app.post('/api/admin/banner', requireAdmin, (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const result = setBannerImage(dataUrl);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastState(result.state);
    res.json(result.state);
  });

  app.delete('/api/admin/banner', requireAdmin, (_req, res) => {
    const state = removeBannerImage();
    broadcastState(state);
    res.json(state);
  });

  app.post('/api/admin/trophy', requireAdmin, (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const result = setTrophyImage(dataUrl);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastState(result.state);
    res.json(result.state);
  });

  app.delete('/api/admin/trophy', requireAdmin, (_req, res) => {
    const state = removeTrophyImage();
    broadcastState(state);
    res.json(state);
  });

  app.post('/api/admin/logo', requireAdmin, (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const result = setNavbarLogoImage(dataUrl);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastState(result.state);
    res.json(result.state);
  });

  app.delete('/api/admin/logo', requireAdmin, (_req, res) => {
    const state = removeNavbarLogoImage();
    broadcastState(state);
    res.json(state);
  });

  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const result = updateTournamentSettingsAndSchedule({
      settings: req.body?.settings,
      schedule: req.body?.schedule,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastState(result.state);
    res.json(result.state);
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

  return app;
}
