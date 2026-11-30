import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';

const logDir = fileURLToPath(new URL('../../logs/', import.meta.url));
const logFile = path.join(logDir, 'api.log');
const SENSITIVE_KEYS = new Set([
  'password',
  'hotelAdminPassword',
  'token',
  'passwordHash',
  'signature',
  'verificationToken',
  'secret',
  'keys',
]);
const MAX_LOG_BODY_LEN = 1500;
const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;
let dirReady = false;
let writesSinceCheck = 0;

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.has(k) ? '[REDACTED]' : redact(v);
    }
    return out;
  }
  return value;
}

function safeJson(value: unknown): string {
  if (value === undefined) return '';
  if (Buffer.isBuffer(value)) return `<Buffer ${value.length} bytes>`;
  try {
    const serialized = JSON.stringify(redact(value));
    if (!serialized) return '';
    return serialized.length > MAX_LOG_BODY_LEN
      ? `${serialized.slice(0, MAX_LOG_BODY_LEN)}... [truncated]`
      : serialized;
  } catch {
    return String(value);
  }
}

async function writeLocalLog(entry: string) {
  try {
    if (!dirReady) {
      await mkdir(logDir, { recursive: true });
      dirReady = true;
    }
    writesSinceCheck += 1;
    if (writesSinceCheck >= 100) {
      writesSinceCheck = 0;
      const info = await stat(logFile).catch(() => null);
      if (info && info.size >= MAX_LOG_FILE_BYTES) {
        await rename(logFile, `${logFile}.1`).catch(() => undefined);
      }
    }
    await appendFile(logFile, `${entry}\n`, 'utf8');
  } catch {
    // Never break API responses if file logging fails
  }
}

/** Logs every API request locally (console + server/logs/api.log) with status, duration, actor, redacted payload, and response body. */
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const start = performance.now();
  let responseBody: unknown;

  const originalJson = res.json.bind(res);
  res.json = (body: unknown) => {
    responseBody = body;
    return originalJson(body);
  };

  const originalSend = res.send.bind(res);
  res.send = (body?: unknown) => {
    if (responseBody === undefined) responseBody = body;
    return originalSend(body);
  };

  res.on('finish', () => {
    const durationMs = Math.round(performance.now() - start);
    const outcome = res.statusCode >= 500 ? 'SERVER_ERROR' : res.statusCode >= 400 ? 'CLIENT_ERROR' : 'SUCCESS';
    const actor = req.auth
      ? `${req.auth.role}:${req.auth.id}`
      : req.platformAdmin
        ? `platform:${req.platformAdmin.id}`
        : 'guest/anon';

    const logRecord = {
      timestamp: new Date().toISOString(),
      outcome,
      status: res.statusCode,
      method: req.method,
      url: req.originalUrl,
      durationMs,
      actor,
      ip: req.ip,
      request: {
        ...(Object.keys(req.query || {}).length ? { query: redact(req.query) } : {}),
        ...(req.body && typeof req.body === 'object' && Object.keys(req.body).length ? { body: redact(req.body) } : {}),
      },
      response: safeJson(responseBody),
    };

    const summary = `[${logRecord.timestamp}] ${outcome} ${res.statusCode} ${req.method} ${req.originalUrl} (${durationMs}ms) | ${actor}`;
    if (res.statusCode >= 400) {
      console.error(summary, '| req:', safeJson(logRecord.request), '| res:', logRecord.response);
    } else {
      console.log(summary);
    }
    void writeLocalLog(JSON.stringify(logRecord));
  });

  next();
}
