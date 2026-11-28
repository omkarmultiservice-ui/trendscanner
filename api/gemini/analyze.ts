import type { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import type { GeminiAnalysisResponse, StockScanRow } from '../../src/types/market.ts';

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    weeklyScaleInsight: { type: Type.STRING },
    biasAndTwinRangeTakeaway: { type: Type.STRING },
    volatilityAndMomentum: { type: Type.STRING },
  },
  required: ['summary', 'weeklyScaleInsight', 'biasAndTwinRangeTakeaway', 'volatilityAndMomentum'],
};

export default async function handler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'GEMINI_API_KEY is not configured in the Vercel project environment variables.',
    });
  }

  const row = req.body?.row as StockScanRow | undefined;
  if (!row?.symbol || !row.weeklyPivots) {
    return res.status(400).json({ error: 'A valid scanner row with weekly pivot levels is required.' });
  }

  const wp = row.weeklyPivots;
  const prompt = `Analyze Indian equity/index ${row.name} (${row.symbol}, ${row.exchange}) using only these supplied scanner readings.

Current price: ₹${row.price}; daily change: ${row.changePercent}%.
Previous week: High ${wp.prevWeekHigh}, Low ${wp.prevWeekLow}, Close ${wp.prevWeekClose}.
Weekly pivots: S3 ${wp.s3}, S2 ${wp.s2}, S1 ${wp.s1}, PP ${wp.pp}, R1 ${wp.r1}, R2 ${wp.r2}, R3 ${wp.r3}.
Price position: ${wp.positionLabel}; scale position ${wp.scalePercent}%.
Long-term Market Bias: ${row.marketBiasLongTerm}.
Short-term Market Bias: ${row.marketBiasShortTerm}.
Trend alignment: ${row.alignment}.
Twin Range signal: ${row.twinRangeSignal}.
EMA10: ${row.ema10}; EMA20: ${row.ema20}.
BBWP: ${row.bbwp}% (${row.bbwpStatus}); BBWP rising: ${row.bbwpSlopeUp}.
PVO: ${row.pvo}; positive: ${row.pvoPositive}.
Daily RSI: ${row.rsi14}; change: ${row.deltaRsi14}.
Daily ADX: ${row.adx14}; change: ${row.deltaAdx14}.
Daily Choppiness: ${row.chop10}; change: ${row.deltaChop14}.

Write an objective concise technical analysis in four sections:
1. Setup summary.
2. Exact location on weekly pivot scale and nearest relevant support/resistance.
3. Interpretation of long/short Market Bias, alignment, and Twin Range.
4. Volatility, trend strength, and momentum from BBWP, PVO, ADX, RSI, and Choppiness.
Do not invent data, predict guaranteed outcomes, or mention indicator configuration/lookback lengths. Clearly distinguish bullish and bearish evidence.`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        systemInstruction: 'You are a concise Indian equities technical analyst. Use only the supplied values. Never invent prices or indicator readings. Explain uncertainty and conflicting signals clearly. Do not provide guaranteed predictions.',
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    const raw = (response.text ?? '').trim();
    if (!raw) throw new Error('Gemini returned an empty analysis. Please try again.');
    const parsed = JSON.parse(raw) as {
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
    return res.status(200).json(result);
  } catch (error) {
    console.error('[api/gemini/analyze]', error);
    const message = error instanceof Error ? error.message : 'Gemini analysis failed';
    return res.status(502).json({ error: message });
  }
}
