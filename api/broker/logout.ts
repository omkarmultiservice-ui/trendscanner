import type { Request, Response } from 'express';
import { logoutSession, requestIsSameOrigin } from '../../server/brokerHttp.ts';

export default function handler(req: Request, res: Response) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!requestIsSameOrigin(req)) return res.status(403).json({ error: 'Invalid request origin' });
  logoutSession(req, res);
  return res.status(200).json({ ok: true });
}
