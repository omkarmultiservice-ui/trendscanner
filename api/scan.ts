import type { Request, Response } from 'express';
import { scanUniverse } from '../server/marketData.ts';
import { readSession } from '../server/brokerHttp.ts';
import type { UniverseCategory } from '../src/types/market.ts';

export default async function handler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const rawUniverse = String(req.query.universe ?? 'all');
    const allowed: UniverseCategory[] = ['all', 'indices', 'fno', 'nifty500'];
    const universe: UniverseCategory = allowed.includes(rawUniverse as UniverseCategory)
      ? rawUniverse as UniverseCategory
      : 'all';
    const rawLimit = req.query.limit;
    const limit = rawLimit === undefined ? undefined : Number(rawLimit);
    if (limit !== undefined && (!Number.isFinite(limit) || limit < 1)) {
      return res.status(400).json({ error: 'Invalid scan limit.' });
    }
    const forceRefresh = req.query.refresh === '1';
    const session = readSession(req, res);
    const data = await scanUniverse(universe, session, {
      limit,
      forceRefresh,
    });
    return res.status(200).json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to scan market universe';
    console.error('[api/scan]', error);
    return res.status(502).json({ error: message });
  }
}
