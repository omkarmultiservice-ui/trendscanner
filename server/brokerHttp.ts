import type { Request, Response } from 'express';
import {
  BROKER_COOKIE_NAME,
  SESSION_TTL_MS,
  deleteNubraSession,
  resolveNubraSession,
  sealBrokerSession,
  type NubraSession,
} from '../../server/nubra.ts';

export function parseCookie(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === BROKER_COOKIE_NAME) {
      try { return decodeURIComponent(part.slice(index + 1).trim()); }
      catch { return null; }
    }
  }
  return null;
}

export function getSessionToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  return parseCookie(req);
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader('Set-Cookie',
    `${BROKER_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`);
}

export function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie',
    `${BROKER_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`);
}

export function requestIsSameOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  const host = (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) || req.headers.host;
  if (typeof origin !== 'string' || typeof host !== 'string') return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

export function readSession(req: Request, res: Response): NubraSession | null {
  const session = resolveNubraSession(getSessionToken(req));
  if (session && session.id !== 'env-session') {
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    setSessionCookie(res, sealBrokerSession(session));
  }
  return session;
}

export function sendError(res: Response, error: unknown, fallback: string): void {
  const message = error instanceof Error ? error.message : fallback;
  res.status(400).json({ error: message });
}

export function logoutSession(req: Request, res: Response): void {
  deleteNubraSession(getSessionToken(req));
  clearSessionCookie(res);
}
