import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { GeminiAnalysisResponse, StockScanRow } from '../types/market';

interface GeminiModalProps {
  row: StockScanRow | null;
  onClose: () => void;
}

function fmt(n: number): string {
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function GeminiModal({ row, onClose }: GeminiModalProps) {
  const [analysis, setAnalysis] = useState<GeminiAnalysisResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!row) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAnalysis(null);

    fetch('/api/gemini/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ row }),
    })
      .then(async (res) => {
        const body = await res.text();
        let json: (GeminiAnalysisResponse & { error?: string }) | null = null;
        try {
          json = JSON.parse(body) as GeminiAnalysisResponse & { error?: string };
        } catch {
          const preview = body.replace(/\\s+/g, ' ').slice(0, 200);
          throw new Error(
            `Gemini API returned a non-JSON response (HTTP ${res.status}). ${preview || 'Check that the Gemini endpoint is deployed.'}`,
          );
        }
        if (!res.ok) throw new Error(json?.error ?? 'Failed to run Gemini analysis');
        return json as GeminiAnalysisResponse;
      })
      .then((data) => {
        if (!cancelled) setAnalysis(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to reach Gemini');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [row]);

  if (!row) return null;

  const wp = row.weeklyPivots;
  const levels = [
    { key: 'S3', val: wp.s3 },
    { key: 'S2', val: wp.s2 },
    { key: 'S1', val: wp.s1 },
    { key: 'PP', val: wp.pp },
    { key: 'R1', val: wp.r1 },
    { key: 'R2', val: wp.r2 },
    { key: 'R3', val: wp.r3 },
  ];
  const span = Math.max(0.01, wp.r3 - wp.s3);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gemini-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-teal-700 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="gemini-modal-title" className="text-lg font-bold text-slate-950">
                Gemini Analysis · {row.symbol}
              </h2>
              <p className="text-xs text-slate-500">
                {row.name} · Current Price: ₹{fmt(row.price)} ({row.change >= 0 ? '+' : ''}
                {row.changePercent.toFixed(2)}%)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Gemini analysis modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Weekly Pivot Point Visual Scale */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-950">
                  Weekly Pivot Point Scale
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  Prev Week H: {fmt(wp.prevWeekHigh)} · L: {fmt(wp.prevWeekLow)} · C:{' '}
                  {fmt(wp.prevWeekClose)}
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs font-semibold text-teal-800">{wp.positionLabel}</div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  Scale Position: {wp.scalePercent.toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Visual Scale Track */}
            <div className="relative pt-7 pb-6 px-2">
              <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-emerald-200 via-slate-300 to-rose-200 relative">
                {levels.map((lvl) => {
                  const pct = Math.min(100, Math.max(0, ((lvl.val - wp.s3) / span) * 100));
                  return (
                    <div
                      key={lvl.key}
                      style={{ left: `${pct}%` }}
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center"
                    >
                      <div
                        className={`w-0.5 ${
                          lvl.key === 'PP' ? 'h-5 bg-slate-950' : 'h-3.5 bg-slate-500'
                        }`}
                      />
                      <span
                        className={`mt-2 text-[10px] font-mono tabular-nums ${
                          lvl.key === 'PP' ? 'font-bold text-slate-950' : 'text-slate-600'
                        }`}
                      >
                        {lvl.key}
                      </span>
                    </div>
                  );
                })}

                {/* Current Price Marker */}
                <div
                  style={{ left: `${wp.scalePercent}%` }}
                  className="absolute -top-6 -translate-x-1/2 flex flex-col items-center"
                >
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-teal-700 text-white rounded whitespace-nowrap">
                    CMP {fmt(row.price)}
                  </span>
                  <div className="w-2.5 h-2.5 rounded-full bg-teal-700 border-2 border-white shadow mt-0.5" />
                </div>
              </div>
            </div>

            {/* Exact Weekly Pivot Grid */}
            <div className="grid grid-cols-7 gap-2 pt-2 border-t border-slate-200 text-center font-mono tabular-nums">
              {levels.map((lvl) => (
                <div key={lvl.key} className="py-1.5">
                  <div className="text-[11px] font-semibold text-slate-500">{lvl.key}</div>
                  <div
                    className={`text-xs mt-0.5 ${
                      lvl.key === 'PP'
                        ? 'font-bold text-slate-950'
                        : lvl.key.startsWith('S')
                          ? 'text-emerald-800'
                          : 'text-rose-800'
                    }`}
                  >
                    {fmt(lvl.val)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Gemini AI Narrative */}
          {loading && (
            <div className="space-y-3 py-4">
              <div className="text-sm text-slate-600">
                Generating technical breakdown with Gemini...
              </div>
              <div className="h-4 bg-slate-100 rounded w-3/4 animate-pulse" />
              <div className="h-4 bg-slate-100 rounded w-full animate-pulse" />
              <div className="h-4 bg-slate-100 rounded w-5/6 animate-pulse" />
            </div>
          )}

          {error && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-800">
              {error}
            </div>
          )}

          {analysis && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Executive Summary
                </h4>
                <p className="text-sm text-slate-800 leading-relaxed">{analysis.summary}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div className="space-y-1">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Weekly PP Scale Position
                  </h4>
                  <p className="text-sm text-slate-800 leading-relaxed">
                    {analysis.weeklyScaleInsight}
                  </p>
                </div>

                <div className="space-y-1">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Market Bias &amp; Twin Range
                  </h4>
                  <p className="text-sm text-slate-800 leading-relaxed">
                    {analysis.biasAndTwinRangeTakeaway}
                  </p>
                </div>
              </div>

              <div className="space-y-1 pt-2 border-t border-slate-100">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Volatility &amp; Momentum
                </h4>
                <p className="text-sm text-slate-800 leading-relaxed">
                  {analysis.volatilityAndMomentum}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
