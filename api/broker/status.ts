import type { Request, Response } from 'express';
import { readSession } from '../../server/brokerHttp.ts';

export default function handler(req: Request, res: Response) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const session = readSession(req, res);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    connected: Boolean(session),
    env: session?.env ?? (process.env.NUBRA_ENV === 'UAT' ? 'UAT' : 'PROD'),
    deviceId: session?.deviceId ?? null,
    phoneMasked: session?.phoneMasked ?? null,
    refDataCount: session?.refDataCount ?? 0,
  });
}
