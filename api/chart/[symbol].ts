import type { Request, Response } from 'express';
import { getInstrumentChart } from '../../server/marketData.ts';
import { readSession } from '../../server/brokerHttp.ts';

export default async function handler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const rawSymbol = req.query.symbol;
    const symbol = (Array.isArray(rawSymbol) ? rawSymbol[0] : rawSymbol ?? '').trim().toUpperCase();
    if (!symbol) return res.status(400).json({ error: 'Symbol is required' });
    const session = readSession(req, res);
    const chart = await getInstrumentChart(symbol, session);
    if (!chart) return res.status(404).json({ error: `Chart data not found for ${symbol}` });
    return res.status(200).json(chart);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch chart data';
    console.error('[api/chart]', error);
    return res.status(502).json({ error: message });
  }
}
