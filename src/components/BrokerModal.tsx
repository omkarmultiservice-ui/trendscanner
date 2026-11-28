import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { NubraStatusResponse } from '../types/market';


async function readApiJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    const preview = text.replace(/\s+/g, ' ').slice(0, 180);
    throw new Error(
      `Broker API returned a non-JSON response (HTTP ${response.status}). ${preview || 'Check the Vercel API deployment.'}`,
    );
  }
}

interface BrokerModalProps {
  open: boolean;
  status: NubraStatusResponse;
  onClose: () => void;
  onAuthenticated: (sessionToken: string) => void;
  onLogout: () => void;
}

export function BrokerModal({
  open,
  status,
  onClose,
  onAuthenticated,
  onLogout,
}: BrokerModalProps) {
  const [step, setStep] = useState<'credentials' | 'otp' | 'pin'>('credentials');
  const [env, setEnv] = useState<'PROD' | 'UAT'>(status.env);
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [otp, setOtp] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!open) return null;

  async function handleSendOtp(e: FormEvent) {
    e.preventDefault();
    const digitsOnlyPin = pin.replace(/\D/g, '');
    if (digitsOnlyPin.length !== 4) {
      setError('Please enter your 4-digit MPIN.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch('/api/broker/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, pin: digitsOnlyPin, env }),
      });
      const json = await readApiJson<{
        pendingId?: string;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !json.pendingId) {
        throw new Error(json.error ?? 'Failed to send Broker OTP');
      }
      setPendingId(json.pendingId);
      setOtp('');
      setInfo(json.message ?? 'OTP sent to your registered mobile number.');
      setStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    if (!pendingId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/broker/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ pendingId, otp }),
      });
      const json = await readApiJson<{
        completed?: boolean;
        requiresPin?: boolean;
        sessionId?: string;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(json.error ?? 'OTP verification failed');
      }
      if (json.completed && json.sessionId) {
        onAuthenticated(json.sessionId);
        setStep('credentials');
        setOtp('');
        setPin('');
        onClose();
      } else {
        if (json.pendingId) setPendingId(json.pendingId);
        setInfo(json.message ?? 'Enter your 4-digit MPIN to complete sign-in.');
        setStep('pin');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyPin(e: FormEvent) {
    e.preventDefault();
    if (!pendingId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/broker/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ pendingId, pin }),
      });
      const json = await readApiJson<{ sessionId?: string; error?: string }>(res);
      if (!res.ok || !json.sessionId) {
        throw new Error(json.error ?? 'MPIN verification failed');
      }
      onAuthenticated(json.sessionId);
      setStep('credentials');
      setOtp('');
      setPin('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MPIN verification failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="broker-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="broker-modal-title" className="text-base font-bold text-slate-950">
              Connect with Broker
            </h2>
            <p className="text-xs text-slate-500">
              Sign in with Registered Mobile Number, 4-Digit MPIN &amp; OTP
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Broker dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {status.connected ? (
            <div className="space-y-4">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900 space-y-1">
                <div className="font-semibold">Broker Session Active</div>
                <div className="text-xs font-mono">
                  Account: {status.phoneMasked ?? 'Active'} · Env: {status.env} · Device:{' '}
                  {status.deviceId}
                </div>
                {status.refDataCount > 0 && (
                  <div className="text-xs">
                    Loaded {status.refDataCount} instruments from Broker Master.
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="w-full py-2.5 px-4 text-sm font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
              >
                Disconnect Broker Session
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enter your registered mobile number and 4-digit MPIN to receive an OTP, then verify the OTP to unlock the live market scanner.
              </p>

              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                  {error}
                </div>
              )}
              {info && (
                <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900">
                  {info}
                </div>
              )}

              {step === 'credentials' && (
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg">
                    {(['PROD', 'UAT'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setEnv(mode)}
                        className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          env === mode
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {mode === 'PROD' ? 'Production' : 'UAT Sandbox'}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="broker-phone"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Registered Mobile Number
                    </label>
                    <input
                      id="broker-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 font-mono"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="broker-mpin"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      4-Digit MPIN
                    </label>
                    <input
                      id="broker-mpin"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      pattern="\d{4}"
                      required
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 font-mono tracking-widest"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    {submitting ? 'Sending OTP...' : 'Send OTP'}
                  </button>
                </form>
              )}

              {step === 'otp' && (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="broker-otp"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Enter SMS OTP Verification Code
                      </label>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={(e) => void handleSendOtp(e as unknown as FormEvent)}
                        className="text-xs font-medium text-teal-700 hover:text-teal-900 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        Resend OTP
                      </button>
                    </div>
                    <input
                      id="broker-otp"
                      type="text"
                      inputMode="numeric"
                      required
                      autoFocus
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="Enter SMS OTP"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 font-mono tracking-widest"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setStep('credentials');
                        setError(null);
                        setInfo(null);
                      }}
                      className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 py-2.5 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                    >
                      {submitting ? 'Verifying OTP...' : 'Verify OTP & Connect'}
                    </button>
                  </div>
                </form>
              )}

              {step === 'pin' && (
                <form onSubmit={handleVerifyPin} className="space-y-4">
                  <div>
                    <label
                      htmlFor="broker-pin-retry"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Re-enter 4-Digit MPIN
                    </label>
                    <input
                      id="broker-pin-retry"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      pattern="\d{4}"
                      required
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 font-mono tracking-widest"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    {submitting ? 'Verifying...' : 'Complete Sign-In'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
