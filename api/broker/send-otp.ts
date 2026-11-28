import type { Request, Response } from 'express';
import { nubraSendOtp } from '../../server/nubra.ts';
import { requestIsSameOrigin, sendError } from '../../server/brokerHttp.ts';

export default async function handler(req: Request, res: Response) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!requestIsSameOrigin(req)) return res.status(403).json({ error: 'Invalid request origin' });
  try {
    const phone = String(req.body?.phone ?? '');
    const pin = String(req.body?.pin ?? '');
    const env = req.body?.env === 'UAT' ? 'UAT' : 'PROD';
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(await nubraSendOtp(phone, pin, env));
  } catch (error) {
    return sendError(res, error, 'Failed to send Broker OTP');
  }
}
