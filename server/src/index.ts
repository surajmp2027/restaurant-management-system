import 'dotenv/config';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { Server as SocketServer } from 'socket.io';
import { prisma } from './lib/prisma.js';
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
const server = http.createServer(app);
const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const io = new SocketServer(server, {
  cors: { origin: clientOrigin, methods: ['GET', 'POST', 'PATCH', 'DELETE'] },
});
app.set('io', io);
configureSocketIO(io);

app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      connectSrc: ["'self'", 'ws:', 'wss:', clientOrigin],
    },
  },
  crossOriginEmbedderPolicy: false,
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'no-referrer' },
}));
app.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  next();
});
app.use(cors({ origin: clientOrigin, credentials: true }));
app.use(express.json({ limit: '32kb' }));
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

app.use('/api', authenticate);
app.use('/api', hotelAdminRouter);
app.use('/api/tables', tablesRouter);
app.use('/api/menu', menuRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/waitlist', waitlistRouter);
app.use('/api', billingRouter);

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
