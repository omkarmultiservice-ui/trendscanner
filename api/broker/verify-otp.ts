import type { Request, Response } from 'express';
import { nubraVerifyOtp } from '../../server/nubra.ts';
import { requestIsSameOrigin, setSessionCookie, sendError } from '../../server/brokerHttp.ts';

export default async function handler(req: Request, res: Response) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!requestIsSameOrigin(req)) return res.status(403).json({ error: 'Invalid request origin' });
  try {
    const pendingId = String(req.body?.pendingId ?? '');
    const otp = String(req.body?.otp ?? '');
    const result = await nubraVerifyOtp(pendingId, otp);
    if (result.completed && result.sealedToken) setSessionCookie(res, result.sealedToken);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      completed: result.completed,
      requiresPin: result.requiresPin,
      sessionId: result.sealedToken,
      pendingId: result.pendingId,
      phoneMasked: result.phoneMasked,
      message: result.message,
    });
  } catch (error) {
    return sendError(res, error, 'Failed to verify OTP');
  }
}
