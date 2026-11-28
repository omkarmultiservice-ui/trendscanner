import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  GeminiAnalysisResponse,
  NubraStatusResponse,
  StockScanRow,
  UniverseCategory,
} from './src/types/market.ts';
import { getInstrumentChart, getMacroTicker, scanUniverse } from './server/marketData.ts';
import {
  BROKER_COOKIE_NAME,
  SESSION_TTL_MS,
  deleteNubraSession,
  nubraSendOtp,
  nubraVerifyOtp,
  nubraVerifyPin,
  refreshSessionExpiry,
  resolveNubraSession,
  sealBrokerSession,
  type NubraSession,
} from './server/nubra.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function extractSessionToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }
  return parseCookieValue(req.headers.cookie, BROKER_COOKIE_NAME);
}

function setBrokerCookie(res: express.Response, sealedToken: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${BROKER_COOKIE_NAME}=${encodeURIComponent(sealedToken)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

function clearBrokerCookie(res: express.Response): void {
  res.setHeader(
    'Set-Cookie',
    `${BROKER_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

function verifyMutationOrigin(req: express.Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader.length > 0) {
    return true;
  }
  const origin = req.headers.origin;
  const expectedHost =
    (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) ||
    req.headers.host;
  if (typeof origin === 'string' && typeof expectedHost === 'string') {
    try {
      const originHost = new URL(origin).host;
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

function resolveAndSlideSession(req: express.Request, res: express.Response): NubraSession | null {
  const token = extractSessionToken(req);
  const session = resolveNubraSession(token);
  if (session && session.id !== 'env-session') {
    refreshSessionExpiry(session);
    setBrokerCookie(res, sealBrokerSession(session));
  }
  return session;
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // 1. Fat Rotating Macro Ticker Endpoint
  app.get('/api/ticker', async (req, res) => {
    try {
      const force = req.query.refresh === '1';
      const items = await getMacroTicker(force);
      res.json({ items, updatedAt: new Date().toISOString() });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch market ticker';
      res.status(502).json({ error: message });
    }
  });

  // 2. Universe Scanner Endpoint (Indices, F&O, Nifty 500, All)
  app.get('/api/scan', async (req, res) => {
    try {
      const rawUniverse = String(req.query.universe ?? 'all');
      const allowed: UniverseCategory[] = ['all', 'indices', 'fno', 'nifty500'];
      const universe: UniverseCategory = allowed.includes(rawUniverse as UniverseCategory)
        ? (rawUniverse as UniverseCategory)
        : 'all';

      const limit = req.query.limit ? Number(req.query.limit) : undefined;
      const forceRefresh = req.query.refresh === '1';
      const session = resolveAndSlideSession(req, res);

      const data = await scanUniverse(universe, session, {
        limit: Number.isFinite(limit) ? limit : undefined,
        forceRefresh,
      });
      res.json(data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to scan market universe';
      res.status(502).json({ error: message });
    }
  });

  // 3. OHLC + Indicators Chart Payload
  app.get('/api/chart/:symbol', async (req, res) => {
    try {
      const symbol = String(req.params.symbol ?? '').trim().toUpperCase();
      if (!symbol) {
        res.status(400).json({ error: 'Symbol is required' });
        return;
      }
      const session = resolveAndSlideSession(req, res);
      const chart = await getInstrumentChart(symbol, session);
      if (!chart) {
        res.status(404).json({ error: `Chart data not found for ${symbol}` });
        return;
      }
      res.json(chart);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch chart data';
      res.status(502).json({ error: message });
    }
  });

  // 4. Ask Gemini (Weekly PP levels + Technical Alignment Analysis)
  app.post('/api/gemini/analyze', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
        });
        return;
      }

      const row = req.body?.row as StockScanRow | undefined;
      if (!row || !row.symbol || !row.weeklyPivots) {
        res.status(400).json({ error: 'Valid stock scan row with weekly pivot levels is required.' });
        return;
      }

      const wp = row.weeklyPivots;
      const prompt = `Analyze Indian equity/index ${row.name} (${row.symbol}, ${row.exchange}) strictly using these verified quantitative readings:

Current Price: ₹${row.price} (${row.change >= 0 ? '+' : ''}${row.changePercent}% today)
Weekly Pivot Point Scale (Previous Week High: ${wp.prevWeekHigh}, Low: ${wp.prevWeekLow}, Close: ${wp.prevWeekClose}):
- S3: ${wp.s3}
- S2: ${wp.s2}
- S1: ${wp.s1}
- Weekly PP (Central Pivot): ${wp.pp}
- R1: ${wp.r1}
- R2: ${wp.r2}
- R3: ${wp.r3}
Current Price Position on Weekly PP Scale: ${wp.positionLabel} (${wp.scalePercent}% from S3 to R3)

Technical Indicator Readings:
- Market Bias CEREBR (Long Term): ${row.marketBiasLongTerm}
- Market Bias CEREBR (Short Term): ${row.marketBiasShortTerm}
- Trend Status: ${row.alignment}
- Twin Range Filter: ${row.twinRangeSignal}
- Daily Fast EMA: ${row.ema10} vs Daily Slow EMA: ${row.ema20}
- BBWP: ${row.bbwp}% (Status: ${row.bbwpStatus}, Upward Slope: ${row.bbwpSlopeUp})
- PVO: ${row.pvo} (${row.pvoPositive ? 'Positive' : 'Negative'})
- Daily RSI: ${row.rsi14} (Delta vs yesterday: ${row.deltaRsi14 >= 0 ? '+' : ''}${row.deltaRsi14})
- Daily ADX: ${row.adx14} (Delta vs yesterday: ${row.deltaAdx14 >= 0 ? '+' : ''}${row.deltaAdx14})
- Daily Choppiness Index: ${row.chop10} (Delta vs yesterday: ${row.deltaChop14 >= 0 ? '+' : ''}${row.deltaChop14})

Provide an objective, concise technical breakdown explaining:
1. Summary of the setup.
2. Exactly where the current price sits on the Weekly PP scale (S3..PP..R3) and what nearest Weekly Pivot support/resistance levels matter next.
3. What the Market Bias Long vs Short Term (${row.alignment}) and Twin Range Filter (${row.twinRangeSignal}) imply.
4. Volatility & trend strength reading from BBWP, PVO, ADX, RSI, and Choppiness Index. Do not mention indicator lookback periods or configuration numbers.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a crisp Indian equities technical analyst. Never invent numbers and never mention indicator lookback periods, lengths, or configuration parameters; cite only the provided prices, indicator states, and Weekly Pivot Point levels. Keep each section to 2-3 clear sentences.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              weeklyScaleInsight: { type: Type.STRING },
              biasAndTwinRangeTakeaway: { type: Type.STRING },
              volatilityAndMomentum: { type: Type.STRING },
            },
            required: [
              'summary',
              'weeklyScaleInsight',
              'biasAndTwinRangeTakeaway',
              'volatilityAndMomentum',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        summary?: string;
        weeklyScaleInsight?: string;
        biasAndTwinRangeTakeaway?: string;
        volatilityAndMomentum?: string;
      };

      const result: GeminiAnalysisResponse = {
        symbol: row.symbol,
        summary: parsed.summary ?? 'Analysis generated.',
        weeklyScaleInsight: parsed.weeklyScaleInsight ?? wp.positionLabel,
        biasAndTwinRangeTakeaway: parsed.biasAndTwinRangeTakeaway ?? `${row.alignment} · Twin Range ${row.twinRangeSignal}`,
        volatilityAndMomentum: parsed.volatilityAndMomentum ?? `BBWP ${row.bbwp}% (${row.bbwpStatus}), ADX ${row.adx14}`,
        keyLevels: {
          immediateSupport: row.price >= wp.pp ? wp.pp : wp.s1,
          pivotPoint: wp.pp,
          immediateResistance: row.price <= wp.pp ? wp.pp : wp.r1,
        },
        generatedAt: new Date().toISOString(),
      };

      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gemini analysis failed';
      res.status(500).json({ error: message });
    }
  });

  // 5. Persistent Broker Authentication Endpoints
  app.get('/api/broker/status', (req, res) => {
    const session = resolveAndSlideSession(req, res);
    const status: NubraStatusResponse = {
      connected: Boolean(session),
      env: session?.env ?? (process.env.NUBRA_ENV === 'UAT' ? 'UAT' : 'PROD'),
      deviceId: session?.deviceId ?? null,
      phoneMasked: session?.phoneMasked ?? null,
      refDataCount: session?.refDataCount ?? 0,
    };
    res.json(status);
  });

  app.post('/api/broker/send-otp', async (req, res) => {
    try {
      const phone = String(req.body?.phone ?? '');
      const pin = String(req.body?.pin ?? '');
      const env = req.body?.env === 'UAT' ? 'UAT' : 'PROD';
      const result = await nubraSendOtp(phone, pin, env);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to send Broker OTP';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/broker/verify-otp', async (req, res) => {
    try {
      const pendingId = String(req.body?.pendingId ?? '');
      const otp = String(req.body?.otp ?? '');
      const result = await nubraVerifyOtp(pendingId, otp);
      if (result.completed && result.sealedToken) {
        setBrokerCookie(res, result.sealedToken);
      }
      res.json({
        completed: result.completed,
        requiresPin: result.requiresPin,
        sessionId: result.sealedToken,
        phoneMasked: result.phoneMasked,
        message: result.message,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to verify OTP';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/broker/verify-pin', async (req, res) => {
    try {
      const pendingId = String(req.body?.pendingId ?? '');
      const pin = String(req.body?.pin ?? '');
      const result = await nubraVerifyPin(pendingId, pin);
      setBrokerCookie(res, result.sealedToken);
      res.json({
        sessionId: result.sealedToken,
        phoneMasked: result.phoneMasked,
        refDataCount: result.refDataCount,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to verify MPIN';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/broker/logout', (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }
    deleteNubraSession(extractSessionToken(req));
    clearBrokerCookie(res);
    res.json({ ok: true });
  });

  // Frontend serving: Vite middleware in dev, dist static in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TrendMismatch server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start TrendMismatch server:', err);
  process.exit(1);
});
