import type { Request, Response } from 'express';
import { getMacroTicker } from '../server/marketData.ts';

export default async function handler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const items = await getMacroTicker(req.query.refresh === '1');
    return res.status(200).json({ items, updatedAt: new Date().toISOString() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch market ticker';
    console.error('[api/ticker]', error);
    return res.status(502).json({ error: message });
  }
}
