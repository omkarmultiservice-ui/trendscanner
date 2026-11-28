import crypto from 'node:crypto';
import type { RawBar } from './indicators.ts';
import type { UniverseInstrument } from './universe.ts';

export const BROKER_COOKIE_NAME = 'tm_broker_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days rolling persistence

export interface NubraSession {
  id: string;
  accessToken: string;
  deviceId: string;
  phoneMasked: string;
  env: 'PROD' | 'UAT';
  refDataCount: number;
  refDataSymbols: Set<string>;
  createdAt: number;
  expiresAt: number;
}

interface SealedSessionPayload {
  id: string;
  accessToken: string;
  deviceId: string;
  phoneMasked: string;
  env: 'PROD' | 'UAT';
  refDataCount: number;
  createdAt: number;
  expiresAt: number;
}

interface PendingOtpSession {
  phone: string;
  pin: string;
  tempToken: string;
  authToken?: string;
  deviceId: string;
  phoneMasked: string;
  env: 'PROD' | 'UAT';
  createdAt: number;
  expiresAt: number;
}

const activeSessions = new Map<string, NubraSession>();

// Ephemeral fallback key used only when BROKER_SESSION_SECRET is not provided in env
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getSessionEncryptionKey(): Buffer {
  const envSecret = process.env.BROKER_SESSION_SECRET?.trim();
  if (!envSecret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('BROKER_SESSION_SECRET is required in production. Add it to Vercel Environment Variables.');
    }
    return EPHEMERAL_FALLBACK_KEY;
  }
  return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
}

// OTP state is carried as an authenticated encrypted token rather than an in-memory
// Map entry. This is required because Vercel may route consecutive requests to
// different serverless instances.
function sealPendingOtp(pending: PendingOtpSession): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSessionEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(pending), 'utf8'),
    cipher.final(),
  ]);
  return `p1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

function unsealPendingOtp(token: string): PendingOtpSession | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== 'p1') return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getSessionEncryptionKey(),
      Buffer.from(parts[1], 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parts[3], 'base64url')),
      decipher.final(),
    ]);
    const pending = JSON.parse(decrypted.toString('utf8')) as PendingOtpSession;
    if (!pending.phone || !pending.pin || !pending.tempToken ||
        !pending.deviceId || !pending.expiresAt || pending.expiresAt <= Date.now()) {
      return null;
    }
    return pending;
  } catch {
    return null;
  }
}

export function sealBrokerSession(session: NubraSession): string {
  const key = getSessionEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const payload: SealedSessionPayload = {
    id: session.id,
    accessToken: session.accessToken,
    deviceId: session.deviceId,
    phoneMasked: session.phoneMasked,
    env: session.env,
    refDataCount: session.refDataCount,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
  };

  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function unsealBrokerSession(token: string): NubraSession | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;

    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const encrypted = Buffer.from(parts[3], 'base64url');

    const key = getSessionEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf8')) as SealedSessionPayload;

    if (!parsed.accessToken || !parsed.expiresAt || parsed.expiresAt <= Date.now()) {
      return null;
    }

    const session: NubraSession = {
      id: parsed.id,
      accessToken: parsed.accessToken,
      deviceId: parsed.deviceId,
      phoneMasked: parsed.phoneMasked,
      env: parsed.env === 'UAT' ? 'UAT' : 'PROD',
      refDataCount: parsed.refDataCount ?? 0,
      refDataSymbols: new Set<string>(),
      createdAt: parsed.createdAt,
      expiresAt: parsed.expiresAt,
    };

    return session;
  } catch {
    return null;
  }
}

function getBaseUrl(env?: 'PROD' | 'UAT'): string {
  const effective = env ?? (process.env.NUBRA_ENV === 'UAT' ? 'UAT' : 'PROD');
  return effective === 'UAT' ? 'https://uatapi.nubra.io' : 'https://api.nubra.io';
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `******${digits.slice(-4)}`;
}

export function getDefaultEnvSession(): NubraSession | null {
  const token = process.env.NUBRA_ACCESS_TOKEN?.trim();
  if (!token) return null;
  const deviceId = process.env.NUBRA_DEVICE_ID?.trim() || 'TRENDMISMATCH_SRV';
  const env: 'PROD' | 'UAT' = process.env.NUBRA_ENV === 'UAT' ? 'UAT' : 'PROD';
  const now = Date.now();
  return {
    id: 'env-session',
    accessToken: token,
    deviceId,
    phoneMasked: 'Env Token',
    env,
    refDataCount: 0,
    refDataSymbols: new Set<string>(),
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
}

export function resolveNubraSession(tokenOrId?: string | null): NubraSession | null {
  if (tokenOrId) {
    // 1. Check active in-memory session cache
    const cached = activeSessions.get(tokenOrId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }
    if (cached && cached.expiresAt <= Date.now()) {
      activeSessions.delete(tokenOrId);
    }

    // 2. Restore sealed AES-256-GCM session token (survives server restarts & page reloads)
    if (tokenOrId.startsWith('v1.')) {
      const restored = unsealBrokerSession(tokenOrId);
      if (restored) {
        activeSessions.set(restored.id, restored);
        return restored;
      }
    }
  }
  return getDefaultEnvSession();
}

export function refreshSessionExpiry(session: NubraSession): NubraSession {
  if (session.id === 'env-session') return session;
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  activeSessions.set(session.id, session);
  return session;
}

export function deleteNubraSession(tokenOrId?: string | null): void {
  if (!tokenOrId) return;
  activeSessions.delete(tokenOrId);
  if (tokenOrId.startsWith('v1.')) {
    const unsealed = unsealBrokerSession(tokenOrId);
    if (unsealed) {
      activeSessions.delete(unsealed.id);
    }
  }
}

export async function nubraSendOtp(
  phone: string,
  pin: string,
  env: 'PROD' | 'UAT' = 'PROD',
): Promise<{ pendingId: string; message: string; next: string; expiry: number }> {
  const cleanPhone = phone.replace(/\D/g, '').slice(-10);
  if (cleanPhone.length !== 10) {
    throw new Error('Please enter a valid 10-digit registered mobile number.');
  }

  const cleanPin = pin.replace(/\D/g, '');
  if (cleanPin.length !== 4) {
    throw new Error('Please enter your valid 4-digit MPIN.');
  }

  const deviceId = `TM_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const url = `${getBaseUrl(env)}/sendphoneotp`;

  // Step 1: Initialize temp_token with skip_totp: true (SMS OTP only, no TOTP)
  const response1 = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-device-id': deviceId,
    },
    body: JSON.stringify({
      phone: cleanPhone,
      skip_totp: true,
    }),
    signal: AbortSignal.timeout(10000),
  });

  let payload = (await response1.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response1.ok || !payload.temp_token) {
    const errMsg =
      (typeof payload.message === 'string' && payload.message) ||
      `Broker OTP request failed (${response1.status}).`;
    throw new Error(errMsg);
  }

  let latestTempToken = String(payload.temp_token);
  const msg1 = String(payload.message ?? '').toLowerCase();
  const otpAlreadyDispatched = payload.next === 'VERIFY_MOBILE' && msg1.includes('otp');

  // Step 2: Explicitly dispatch SMS OTP using x-temp-token when Step 1 only issued temp_token
  if (!otpAlreadyDispatched) {
    const response2 = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceId,
        'x-temp-token': latestTempToken,
      },
      body: JSON.stringify({
        phone: cleanPhone,
        skip_totp: true,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const payload2 = (await response2.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response2.ok) {
      if (payload.next !== 'VERIFY_MOBILE') {
        const errMsg =
          (typeof payload2.message === 'string' && payload2.message) ||
          `Broker OTP dispatch failed (${response2.status}).`;
        throw new Error(errMsg);
      }
    } else {
      if (typeof payload2.temp_token === 'string' && payload2.temp_token) {
        latestTempToken = payload2.temp_token;
      }
      payload = payload2;
    }
  }

  const now = Date.now();
  const pendingId = sealPendingOtp({
    phone: cleanPhone,
    pin: cleanPin,
    tempToken: latestTempToken,
    deviceId,
    phoneMasked: maskPhone(cleanPhone),
    env,
    createdAt: now,
    expiresAt: now + 10 * 60 * 1000,
  });

  return {
    pendingId,
    message: String(payload.message ?? 'OTP sent to your registered mobile number.'),
    next: String(payload.next ?? 'VERIFY_MOBILE'),
    expiry: Number(payload.expiry ?? 30),
  };
}

export async function nubraVerifyOtp(
  pendingId: string,
  otp: string,
): Promise<{
  completed: boolean;
  requiresPin: boolean;
  session?: NubraSession;
  sealedToken?: string;
  phoneMasked: string;
  message: string;
  pendingId?: string;
}> {
  const pending = unsealPendingOtp(pendingId);
  if (!pending) {
    throw new Error('OTP session expired or not found. Please request a new OTP.');
  }

  const cleanOtp = otp.trim();
  if (!cleanOtp) {
    throw new Error('Please enter the OTP sent to your registered mobile number.');
  }

  // Step 3: Verify mobile OTP if authToken hasn't already been obtained
  let authToken = pending.authToken;
  if (!authToken) {
    const url = `${getBaseUrl(pending.env)}/verifyphoneotp`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': pending.deviceId,
        'x-temp-token': pending.tempToken,
      },
      body: JSON.stringify({
        phone: pending.phone,
        otp: cleanOtp,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const errMsg =
        (typeof payload.message === 'string' && payload.message) ||
        `OTP verification failed (${response.status}).`;
      throw new Error(errMsg);
    }

    const directSessionToken =
      (typeof payload.session_token === 'string' && payload.session_token) || null;
    if (directSessionToken && payload.next !== 'VERIFY_PIN') {
      const session = await createAuthenticatedSession(
        directSessionToken,
        pending.deviceId,
        pending.phoneMasked,
        pending.env,
      );
      const sealedToken = sealBrokerSession(session);
      return {
        completed: true,
        requiresPin: false,
        session,
        sealedToken,
        phoneMasked: session.phoneMasked,
        message: 'Connected to Broker',
      };
    }

    authToken =
      (typeof payload.auth_token === 'string' && payload.auth_token) ||
      (typeof payload.access_token === 'string' && payload.access_token) ||
      (typeof payload.token === 'string' && payload.token) ||
      undefined;

    if (!authToken) {
      if (typeof payload.temp_token === 'string' && payload.temp_token) {
        pending.tempToken = payload.temp_token;
      }
      return {
        completed: false,
        requiresPin: true,
        pendingId: sealPendingOtp(pending),
        phoneMasked: pending.phoneMasked,
        message: String(payload.message ?? 'OTP verified. Enter your 4-digit MPIN.'),
      };
    }

    pending.authToken = authToken;
    pending.expiresAt = Date.now() + 10 * 60 * 1000;
  }

  // Step 4: Verify 4-digit MPIN using Authorization: Bearer <auth_token> (no x-temp-token)
  const pinResult = await executeVerifyPin(pending, authToken, pending.pin);

  return {
    completed: true,
    requiresPin: false,
    session: pinResult.session,
    sealedToken: pinResult.sealedToken,
    phoneMasked: pinResult.phoneMasked,
    message: 'Connected to Broker',
  };
}

async function executeVerifyPin(
  pending: PendingOtpSession,
  bearerAuthToken: string,
  pin: string,
): Promise<{
  session: NubraSession;
  sealedToken: string;
  phoneMasked: string;
  refDataCount: number;
}> {
  const url = `${getBaseUrl(pending.env)}/verifypin`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearerAuthToken}`,
      'x-device-id': pending.deviceId,
    },
    body: JSON.stringify({
      pin: pin.trim(),
    }),
    signal: AbortSignal.timeout(10000),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const sessionToken =
    (typeof payload.session_token === 'string' && payload.session_token) ||
    (typeof payload.access_token === 'string' && payload.access_token) ||
    (typeof payload.token === 'string' && payload.token) ||
    null;

  if (!response.ok || !sessionToken) {
    const errMsg =
      (typeof payload.message === 'string' && payload.message) ||
      `MPIN verification failed (${response.status}).`;
    throw new Error(errMsg);
  }

  const session = await createAuthenticatedSession(
    sessionToken,
    pending.deviceId,
    pending.phoneMasked,
    pending.env,
  );
  const sealedToken = sealBrokerSession(session);

  return {
    session,
    sealedToken,
    phoneMasked: session.phoneMasked,
    refDataCount: session.refDataCount,
  };
}

export async function nubraVerifyPin(
  pendingId: string,
  pin: string,
): Promise<{
  session: NubraSession;
  sealedToken: string;
  phoneMasked: string;
  refDataCount: number;
}> {
  const pending = unsealPendingOtp(pendingId);
  if (!pending) {
    throw new Error('Verification session expired. Please restart Broker login.');
  }

  const bearer = pending.authToken ?? pending.tempToken;
  const result = await executeVerifyPin(pending, bearer, pin);
  return result;
}

async function createAuthenticatedSession(
  accessToken: string,
  deviceId: string,
  phoneMasked: string,
  env: 'PROD' | 'UAT',
): Promise<NubraSession> {
  const id = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const session: NubraSession = {
    id,
    accessToken,
    deviceId,
    phoneMasked,
    env,
    refDataCount: 0,
    refDataSymbols: new Set<string>(),
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };

  try {
    const refSymbols = await fetchNubraRefDataSymbols(session, 'NSE');
    session.refDataSymbols = refSymbols;
    session.refDataCount = refSymbols.size;
  } catch {
    // Refdata enrichment is optional if weekend/holiday returns empty
  }

  activeSessions.set(id, session);
  return session;
}

export async function fetchNubraRefDataSymbols(
  session: NubraSession,
  exchange: 'NSE' | 'BSE' | 'MCX' = 'NSE',
): Promise<Set<string>> {
  const today = new Date().toISOString().slice(0, 10);
  const url = `${getBaseUrl(session.env)}/refdata/refdata/${today}?exchange=${exchange}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      'x-device-id': session.deviceId,
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Broker refdata returned ${response.status}`);
  }

  const data = (await response.json()) as {
    refdata?: Array<{ asset?: string; stock_name?: string }>;
  };

  const symbols = new Set<string>();
  for (const item of data.refdata ?? []) {
    if (item.asset) symbols.add(item.asset.toUpperCase());
    else if (item.stock_name) symbols.add(item.stock_name.toUpperCase());
  }
  return symbols;
}

export async function fetchNubraDailyBars(
  session: NubraSession,
  instrument: UniverseInstrument,
): Promise<RawBar[] | null> {
  const start = new Date(Date.now() - 1825 * 86400 * 1000).toISOString();
  const url = `${getBaseUrl(session.env)}/charts/timeseries`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.accessToken}`,
      'x-device-id': session.deviceId,
    },
    body: JSON.stringify({
      query: [
        {
          exchange: instrument.exchange,
          type: instrument.nubraType,
          values: [instrument.symbol],
          fields: ['open', 'high', 'low', 'close', 'cumulative_volume'],
          interval: '1d',
          startDate: start,
        },
      ],
    }),
    signal: AbortSignal.timeout(9000),
  });

  if (!response.ok) return null;

  const payload = (await response.json()) as {
    result?: Array<{
      timestamps?: number[];
      values?: {
        open?: number[];
        high?: number[];
        low?: number[];
        close?: number[];
        cumulative_volume?: number[];
      };
    }>;
  };

  const entry = payload.result?.[0];
  const timestamps = entry?.timestamps ?? [];
  const vals = entry?.values;
  if (!vals || timestamps.length < 40) return null;

  const bars: RawBar[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const o = vals.open?.[i];
    const h = vals.high?.[i];
    const l = vals.low?.[i];
    const c = vals.close?.[i];
    if (o == null || h == null || l == null || c == null) continue;
    const tsMs = timestamps[i] > 1e15 ? Math.floor(timestamps[i] / 1e6) : timestamps[i];
    bars.push({
      date: new Date(tsMs).toISOString().slice(0, 10),
      timestampMs: tsMs,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: vals.cumulative_volume?.[i] ?? 0,
    });
  }

  return bars.length >= 40 ? bars : null;
}
