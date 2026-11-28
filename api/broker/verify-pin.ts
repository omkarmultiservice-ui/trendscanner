import type { Request, Response } from 'express';
import { nubraVerifyPin } from '../../server/nubra.ts';
import { requestIsSameOrigin, setSessionCookie, sendError } from '../../server/brokerHttp.ts';

export default async function handler(req: Request, res: Response) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!requestIsSameOrigin(req)) return res.status(403).json({ error: 'Invalid request origin' });
  try {
    const pendingId = String(req.body?.pendingId ?? '');
    const pin = String(req.body?.pin ?? '');
    const result = await nubraVerifyPin(pendingId, pin);
    setSessionCookie(res, result.sealedToken);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      sessionId: result.sealedToken,
      phoneMasked: result.phoneMasked,
      refDataCount: result.refDataCount,
    });
  } catch (error) {
    return sendError(res, error, 'Failed to verify MPIN');
  }
}
