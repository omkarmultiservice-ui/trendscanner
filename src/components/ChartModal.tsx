import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ChartPayload, StockScanRow } from '../types/market';

interface ChartModalProps {
  row: StockScanRow | null;
  brokerSessionToken: string | null;
  onClose: () => void;
}

export function ChartModal({ row, brokerSessionToken, onClose }: ChartModalProps) {
  const [payload, setPayload] = useState<ChartPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!row) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setHoverIdx(null);

    const headers: Record<string, string> = {};
    if (brokerSessionToken) {
      headers.Authorization = `Bearer ${brokerSessionToken}`;
    }

    fetch(`/api/chart/${encodeURIComponent(row.symbol)}`, {
      headers,
      credentials: 'include',
    })
      .then(async (res) => {
        const json = (await res.json()) as ChartPayload & { error?: string };
        if (!res.ok) throw new Error(json.error ?? 'Failed to load chart');
        return json;
      })
      .then((data) => {
        if (!cancelled) {
          setPayload(data);
          setHoverIdx(data.candles.length - 1);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load chart');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [row, brokerSessionToken]);

  if (!row) return null;

  const candles = payload?.candles ?? [];
  const activeCandle =
    hoverIdx !== null && candles[hoverIdx] ? candles[hoverIdx] : candles[candles.length - 1];

  const width = 920;
  const priceHeight = 290;
  const bbwpHeight = 120;
  const padL = 16;
  const padR = 72;
  const padT = 16;
  const padB = 18;
  const plotW = width - padL - padR;

  let minP = Infinity;
  let maxP = -Infinity;
  for (const c of candles) {
    minP = Math.min(minP, c.low, c.ema10 ?? c.low, c.ema20 ?? c.low, c.twinRangeFilt ?? c.low);
    maxP = Math.max(maxP, c.high, c.ema10 ?? c.high, c.ema20 ?? c.high, c.twinRangeFilt ?? c.high);
  }
  if (!Number.isFinite(minP) || !Number.isFinite(maxP) || minP === maxP) {
    minP = row.price * 0.95;
    maxP = row.price * 1.05;
  }
  const pPad = (maxP - minP) * 0.06;
  minP -= pPad;
  maxP += pPad;

  const xAt = (idx: number) =>
    candles.length <= 1 ? padL + plotW / 2 : padL + (idx / (candles.length - 1)) * plotW;

  const yPrice = (val: number) =>
    padT + ((maxP - val) / (maxP - minP)) * (priceHeight - padT - padB);

  const yBbwp = (val: number) =>
    14 + ((100 - val) / 100) * (bbwpHeight - 28);

  const buildLinePath = (getter: (i: number) => number | null, yFn: (v: number) => number) => {
    let d = '';
    for (let i = 0; i < candles.length; i++) {
      const v = getter(i);
      if (v === null) continue;
      const x = xAt(i).toFixed(1);
      const y = yFn(v).toFixed(1);
      d += d === '' ? `M ${x} ${y}` : ` L ${x} ${y}`;
    }
    return d;
  };

  const wp = payload?.weeklyPivots ?? row.weeklyPivots;
  const candleWidth = Math.max(3, Math.min(8, plotW / Math.max(1, candles.length) - 2));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chart-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="chart-modal-title" className="text-lg font-bold text-slate-950">
              {row.symbol} · {row.name}
            </h2>
            <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
              Daily OHLCV · Daily EMA · Twin Range Filter · BBWP
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chart modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {loading && (
            <div className="h-80 flex items-center justify-center text-sm text-slate-500">
              Loading daily candlestick and indicator series...
            </div>
          )}

          {error && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-800">
              {error}
            </div>
          )}

          {!loading && !error && candles.length > 0 && (
            <>
              {/* Crosshair readout strip */}
              {activeCandle && (
                <div className="flex flex-wrap items-center justify-between gap-4 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums">
                  <div className="flex flex-wrap items-center gap-4 text-slate-700">
                    <span className="font-semibold text-slate-950">{activeCandle.date}</span>
                    <span>O: {activeCandle.open.toFixed(2)}</span>
                    <span>H: {activeCandle.high.toFixed(2)}</span>
                    <span>L: {activeCandle.low.toFixed(2)}</span>
                    <span>C: {activeCandle.close.toFixed(2)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-teal-700">
                      Fast EMA: {activeCandle.ema10?.toFixed(2) ?? '—'}
                    </span>
                    <span className="text-amber-700">
                      Slow EMA: {activeCandle.ema20?.toFixed(2) ?? '—'}
                    </span>
                    <span className="text-indigo-700">
                      Twin Filter: {activeCandle.twinRangeFilt?.toFixed(2) ?? '—'}
                    </span>
                    <span className="text-slate-700">
                      BBWP: {activeCandle.bbwp?.toFixed(1) ?? '—'}%
                    </span>
                  </div>
                </div>
              )}

              {/* Price + EMA + Twin Range + Weekly Pivots SVG */}
              <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
                <svg
                  viewBox={`0 0 ${width} ${priceHeight}`}
                  className="w-full h-auto block"
                  onMouseLeave={() => setHoverIdx(candles.length - 1)}
                >
                  {/* Weekly Pivot Reference Lines (R1, PP, S1) */}
                  {[
                    { label: 'W-R1', val: wp.r1, color: '#e11d48' },
                    { label: 'W-PP', val: wp.pp, color: '#0f172a' },
                    { label: 'W-S1', val: wp.s1, color: '#059669' },
                  ].map((lvl) => {
                    if (lvl.val < minP || lvl.val > maxP) return null;
                    const y = yPrice(lvl.val);
                    return (
                      <g key={lvl.label}>
                        <line
                          x1={padL}
                          x2={width - padR}
                          y1={y}
                          y2={y}
                          stroke={lvl.color}
                          strokeOpacity={0.35}
                          strokeDasharray="4 4"
                        />
                        <text
                          x={width - padR + 6}
                          y={y + 3}
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                          fill={lvl.color}
                        >
                          {lvl.label} {lvl.val.toFixed(0)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Candlesticks */}
                  {candles.map((c, i) => {
                    const x = xAt(i);
                    const up = c.close >= c.open;
                    const color = up ? '#16a34a' : '#dc2626';
                    const topBody = yPrice(Math.max(c.open, c.close));
                    const botBody = yPrice(Math.min(c.open, c.close));
                    const bodyH = Math.max(1.5, botBody - topBody);
                    return (
                      <g key={c.date}>
                        <line
                          x1={x}
                          x2={x}
                          y1={yPrice(c.high)}
                          y2={yPrice(c.low)}
                          stroke={color}
                          strokeWidth={1.2}
                        />
                        <rect
                          x={x - candleWidth / 2}
                          y={topBody}
                          width={candleWidth}
                          height={bodyH}
                          fill={color}
                        />
                        <rect
                          x={x - plotW / candles.length / 2}
                          y={0}
                          width={plotW / candles.length}
                          height={priceHeight}
                          fill="transparent"
                          onMouseEnter={() => setHoverIdx(i)}
                        />
                      </g>
                    );
                  })}

                  {/* Fast EMA, Slow EMA, Twin Range Filter Paths */}
                  <path
                    d={buildLinePath((i) => candles[i].ema20, yPrice)}
                    fill="none"
                    stroke="#d97706"
                    strokeWidth={1.6}
                  />
                  <path
                    d={buildLinePath((i) => candles[i].ema10, yPrice)}
                    fill="none"
                    stroke="#0d9488"
                    strokeWidth={1.6}
                  />
                  <path
                    d={buildLinePath((i) => candles[i].twinRangeFilt, yPrice)}
                    fill="none"
                    stroke="#4f46e5"
                    strokeWidth={1.5}
                    strokeDasharray="3 2"
                  />

                  {/* Hover crosshair */}
                  {hoverIdx !== null && candles[hoverIdx] && (
                    <line
                      x1={xAt(hoverIdx)}
                      x2={xAt(hoverIdx)}
                      y1={padT}
                      y2={priceHeight - padB}
                      stroke="#64748b"
                      strokeWidth={1}
                      strokeDasharray="2 2"
                    />
                  )}
                </svg>

                {/* BBWP Sub-pane */}
                <div className="border-t border-slate-200 bg-slate-50/50">
                  <div className="px-3 pt-1.5 flex items-center justify-between text-[11px] font-mono text-slate-600">
                    <span>BBWP &amp; Signal Line</span>
                    <span>Volatility Percentile</span>
                  </div>
                  <svg viewBox={`0 0 ${width} ${bbwpHeight}`} className="w-full h-auto block">
                    <line
                      x1={padL}
                      x2={width - padR}
                      y1={yBbwp(50)}
                      y2={yBbwp(50)}
                      stroke="#94a3b8"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                    <path
                      d={buildLinePath((i) => candles[i].bbwpSma9, yBbwp)}
                      fill="none"
                      stroke="#ea580c"
                      strokeWidth={1.5}
                    />
                    <path
                      d={buildLinePath((i) => candles[i].bbwp, yBbwp)}
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth={1.8}
                    />
                  </svg>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
