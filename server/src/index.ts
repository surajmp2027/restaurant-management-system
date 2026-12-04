import 'dotenv/config';
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { Server as SocketServer } from 'socket.io';
import { prisma } from './lib/prisma.js';
import { ACCESS_COOKIE, CSRF_COOKIE, parseCookies, PLATFORM_ACCESS_COOKIE, PLATFORM_REFRESH_COOKIE, REFRESH_COOKIE } from './lib/cookies.js';
import { authenticate } from './middleware/auth.js';
import { requestLogger } from './middleware/logger.js';
import { sanitizeRequest } from './middleware/security.js';
import { configureSocketIO } from './realtime/socket.js';
import authRouter from './routes/auth.js';
import billingRouter from './routes/billing.js';
import guestGameRouter from './routes/guest-games.js';
import hotelAdminRouter from './routes/hotel-admin.js';
import inventoryRouter from './routes/inventory.js';
import menuRouter from './routes/menu.js';
import ordersRouter from './routes/orders.js';
import platformRouter from './routes/platform.js';
import publicRouter from './routes/public.js';
import tablesRouter from './routes/tables.js';
import waitlistRouter from './routes/waitlist.js';

const app = express();
const sslKeyPath = process.env.HTTPS_KEY_PATH;
const sslCertPath = process.env.HTTPS_CERT_PATH;
const server = sslKeyPath && sslCertPath && fs.existsSync(sslKeyPath) && fs.existsSync(sslCertPath)
  ? https.createServer({ key: fs.readFileSync(sslKeyPath), cert: fs.readFileSync(sslCertPath) }, app)
  : http.createServer(app);
server.headersTimeout = 15_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;
app.set('trust proxy', 1);
const rawOrigins = (process.env.CORS_ORIGIN || process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter((o) => o && o !== '*');
const allowedOrigins = new Set(
  process.env.NODE_ENV === 'production'
    ? rawOrigins
    : [...rawOrigins, 'http://localhost:5173', 'http://127.0.0.1:5173'],
);
const clientOrigin = rawOrigins[0] || 'http://localhost:5173';
const corsOriginCheck = (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
  if (!origin || allowedOrigins.has(origin)) return cb(null, true);
  return cb(Object.assign(new Error('Origin not allowed by CORS.'), { status: 403 }));
};
const io = new SocketServer(server, {
  cors: { origin: corsOriginCheck, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'] },
});
app.set('io', io);
configureSocketIO(io);

app.disable('x-powered-by');
app.use((req: Request, res: Response, next: NextFunction) => {
  if (process.env.NODE_ENV === 'production' && req.headers['x-forwarded-proto'] === 'http') {
    return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
  }
  const rawUrl = req.originalUrl || req.url || '';
  if (rawUrl.includes('..') || /%2e%2e/i.test(rawUrl) || rawUrl.includes('\0') || /%00/i.test(rawUrl) || rawUrl.includes('\\')) {
    return res.status(400).json({ error: 'Invalid request path.' });
  }
  return next();
});
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      connectSrc: ["'self'", 'ws:', 'wss:', clientOrigin],
    },
  },
  hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31_536_000, includeSubDomains: true, preload: true } : false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'same-origin' },
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'no-referrer' },
}));
app.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  next();
});
app.use(cors({ origin: corsOriginCheck, credentials: true }));
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ error: 'Cross-origin request blocked.' });
  }
  const path = req.path;
  if (
    path.startsWith('/public') ||
    path === '/auth/login' ||
    path === '/platform/auth/login'
  ) {
    return next();
  }
  const cookies = parseCookies(req.headers.cookie);
  const usingCookieAuth = Boolean(
    cookies[ACCESS_COOKIE] ||
    cookies[REFRESH_COOKIE] ||
    cookies[PLATFORM_ACCESS_COOKIE] ||
    cookies[PLATFORM_REFRESH_COOKIE],
  );
  if (usingCookieAuth) {
    const csrfHeader = String(req.headers['x-csrf-token'] || '');
    const csrfCookie = String(cookies[CSRF_COOKIE] || '');
    const a = Buffer.from(csrfHeader);
    const b = Buffer.from(csrfCookie);
    if (!csrfHeader || !csrfCookie || a.length !== b.length || !timingSafeEqual(a, b)) {
      return res.status(403).json({ error: 'Invalid or missing CSRF token.' });
    }
  }
  return next();
});
app.use(express.json({ limit: '128kb' }));
app.use(sanitizeRequest);
app.use('/api', requestLogger);

const globalApiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false });
const publicLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });
app.use('/api', globalApiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/platform/auth/login', authLimiter);
app.use('/api/public', publicLimiter);

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/ready', async (_req, res) => {
  try {
    await prisma.$runCommandRaw({ ping: 1 });
    return res.json({ ok: true, database: 'connected' });
  } catch {
    return res.status(503).json({ ok: false, database: 'disconnected' });
  }
});

app.use('/uploads', express.static(fileURLToPath(new URL('../uploads/', import.meta.url)), { maxAge: '1d', immutable: true }));

app.use('/api/platform', platformRouter);
app.use('/api/public', guestGameRouter);
app.use('/api/public', publicRouter);
app.use('/api', authRouter);

app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
app.use('/api', authenticate);
app.use('/api', hotelAdminRouter);
app.use('/api/tables', tablesRouter);
app.use('/api/menu', menuRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/waitlist', waitlistRouter);
app.use('/api', billingRouter);

app.use('/api', (_req: Request, res: Response) => {
  return res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((error: { code?: string | number; status?: number; message?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (error?.code === 'P2002' || error?.code === 11000) {
    return res.status(409).json({ error: 'That name or email is already in use in this workspace.' });
  }
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Image must be 5 MB or smaller.' });
  const status = Number(error?.status) || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({ error: status >= 500 ? 'A server error occurred.' : error.message });
});

const port = Number(process.env.PORT) || 5000;
server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the existing process on port ${port} or set a different PORT in server/.env.`);
    process.exit(1);
  }
  console.error('Server error:', error);
  process.exit(1);
});

server.listen(port, async () => {
  if (!process.env.DATABASE_URL) {
    console.warn('DATABASE_URL is not configured. API is running, but data routes require MongoDB.');
    return;
  }
  try {
    await prisma.$connect();
    console.log(`Prisma connected to MongoDB. API and realtime server listening on :${port}.`);
  } catch (error) {
    console.error('MongoDB connection failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}. Closing server and Prisma connection...`);
  io.close();
  server.closeAllConnections?.();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
