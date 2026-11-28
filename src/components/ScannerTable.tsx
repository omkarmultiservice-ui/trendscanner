import {
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  Link2,
  Sparkles,
} from 'lucide-react';
import type { StockScanRow } from '../types/market';

export type SortField =
  | 'symbol'
  | 'price'
  | 'bbwp'
  | 'pvo'
  | 'rsi14'
  | 'adx14'
  | 'chop10';

interface ScannerTableProps {
  rows: StockScanRow[];
  loading: boolean;
  brokerConnected: boolean;
  onOpenBroker: () => void;
  sortField: SortField;
  sortAsc: boolean;
  onSort: (field: SortField) => void;
  onOpenChart: (row: StockScanRow) => void;
  onAskGemini: (row: StockScanRow) => void;
  onResetFilters: () => void;
}

function formatPrice(n: number): string {
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatCompactNum(n: number): string {
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function formatSigned(n: number): string {
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}`;
}

function shortBbwpStatus(status: StockScanRow['bbwpStatus']): string {
  switch (status) {
    case 'Early Expansion':
      return 'Early Exp';
    case 'Mid Expansion':
      return 'Mid Exp';
    case 'High Volatility':
      return 'High Vol';
    default:
      return status;
  }
}

function SortHeader({
  label,
  field,
  activeField,
  onSort,
  align = 'left',
}: {
  label: string;
  field: SortField;
  activeField: SortField;
  onSort: (f: SortField) => void;
  align?: 'left' | 'right';
}) {
  const isActive = activeField === field;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`inline-flex items-center gap-0.5 font-semibold text-[11px] leading-tight text-slate-600 hover:text-slate-950 cursor-pointer whitespace-nowrap ${
        align === 'right' ? 'justify-end w-full' : ''
      } ${isActive ? 'text-slate-950' : ''}`}
    >
      <span>{label}</span>
      <ArrowUpDown className="w-2.5 h-2.5 text-slate-400 shrink-0" aria-hidden="true" />
    </button>
  );
}

export function ScannerTable({
  rows,
  loading,
  brokerConnected,
  onOpenBroker,
  sortField,
  onSort,
  onOpenChart,
  onAskGemini,
  onResetFilters,
}: ScannerTableProps) {
  if (!brokerConnected && rows.length === 0 && !loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-14 text-center">
        <div className="mx-auto w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mb-4">
          <Link2 className="w-5 h-5" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold text-slate-950">
          Connect with Broker to Start Scanning
        </h2>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
          The scanner is currently vacant. Sign in with your Broker account to load Nifty 500, Nifty F&amp;O stocks, and Indian Indices.
        </p>
        <button
          type="button"
          onClick={onOpenBroker}
          className="mt-5 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
        >
          Connect with Broker
        </button>
      </div>
    );
  }

  if (loading && rows.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 text-xs text-slate-500">
          Scanning market constituents and computing technical indicators...
        </div>
        <div className="divide-y divide-slate-100">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="h-12 px-4 flex items-center gap-4 animate-pulse">
              <div className="h-3.5 w-28 bg-slate-200 rounded" />
              <div className="h-3.5 w-20 bg-slate-100 rounded" />
              <div className="h-3.5 w-16 bg-slate-100 rounded" />
              <div className="h-3.5 w-20 bg-slate-100 rounded" />
              <div className="h-3.5 w-20 bg-slate-100 rounded" />
              <div className="h-3.5 flex-1 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <h2 className="text-base font-semibold text-slate-900">
          No stocks or indices match the active filters
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
          Try switching the EMA radio back to Any EMA or unchecking BBWP Expansion / PVO Positive to view all scanned constituents.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
        >
          Reset Filters
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="w-full overflow-x-auto lg:overflow-x-visible">
        <table className="w-full table-auto border-collapse text-left">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 leading-tight">
              <th className="py-2.5 pl-3 pr-1 whitespace-nowrap">
                <SortHeader label="1. Stock" field="symbol" activeField={sortField} onSort={onSort} />
              </th>
              <th className="py-2.5 px-1 whitespace-nowrap text-right">
                <SortHeader
                  label="2. Price"
                  field="price"
                  activeField={sortField}
                  onSort={onSort}
                  align="right"
                />
              </th>
              <th className="py-2.5 px-1 whitespace-nowrap">3. Bias LT</th>
              <th className="py-2.5 px-1 whitespace-nowrap">4. Bias ST</th>
              <th className="py-2.5 px-1 whitespace-nowrap">5. Alignment</th>
              <th className="py-2.5 px-1 whitespace-nowrap">6. Twin Range</th>
              <th className="py-2.5 px-1 whitespace-nowrap">7. Daily EMA</th>
              <th className="py-2.5 px-1 whitespace-nowrap">
                <SortHeader label="8. BBWP" field="bbwp" activeField={sortField} onSort={onSort} />
              </th>
              <th className="py-2.5 px-1 whitespace-nowrap text-right">
                <SortHeader
                  label="9. PVO"
                  field="pvo"
                  activeField={sortField}
                  onSort={onSort}
                  align="right"
                />
              </th>
              <th className="py-2.5 px-1 whitespace-nowrap text-right">
                <SortHeader
                  label="10. Daily RSI"
                  field="rsi14"
                  activeField={sortField}
                  onSort={onSort}
                  align="right"
                />
              </th>
              <th className="py-2.5 px-1 whitespace-nowrap text-right">
                <SortHeader
                  label="11. Daily ADX"
                  field="adx14"
                  activeField={sortField}
                  onSort={onSort}
                  align="right"
                />
              </th>
              <th className="py-2.5 px-1 whitespace-nowrap text-right">
                <SortHeader
                  label="12. Choppiness"
                  field="chop10"
                  activeField={sortField}
                  onSort={onSort}
                  align="right"
                />
              </th>
              <th className="py-2.5 px-1 whitespace-nowrap text-center">13. Chart</th>
              <th className="py-2.5 pl-1 pr-3 whitespace-nowrap text-center">14. Ask Gemini</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {rows.map((row) => {
              const priceUp = row.change >= 0;
              const isDivergent = row.alignment === 'Divergent';
              const ema10Gt = row.ema10 >= row.ema20;
              const universeLabel = row.isIndex
                ? 'Index'
                : row.isFno
                  ? 'F&O'
                  : 'N500';
              const stMatchesTwin =
                (row.marketBiasShortTerm === 'Bullish' && row.twinRangeSignal === 'Long') ||
                (row.marketBiasShortTerm === 'Bearish' && row.twinRangeSignal === 'Short');

              return (
                <tr
                  key={row.symbol}
                  className="hover:bg-slate-50/80 transition-colors align-middle"
                >
                  {/* 1. Stock Name */}
                  <td className="py-2 pl-3 pr-1 whitespace-nowrap">
                    <div className="font-semibold text-slate-950 text-xs leading-tight">
                      {row.symbol}
                    </div>
                    <div className="text-[10px] text-slate-500 max-w-[115px] truncate leading-tight">
                      {row.name} · {universeLabel}
                    </div>
                  </td>

                  {/* 2. Price */}
                  <td className="py-2 px-1 whitespace-nowrap text-right font-mono tabular-nums">
                    <div className="font-semibold text-slate-950 text-xs leading-tight">
                      {row.isIndex ? formatPrice(row.price) : `₹${formatPrice(row.price)}`}
                    </div>
                    <div
                      className={`inline-flex items-center justify-end gap-0.5 text-[10px] font-medium leading-tight ${
                        priceUp ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {priceUp ? (
                        <ArrowUpRight className="w-2.5 h-2.5" aria-hidden="true" />
                      ) : (
                        <ArrowDownRight className="w-2.5 h-2.5" aria-hidden="true" />
                      )}
                      <span>
                        {priceUp ? '+' : ''}
                        {row.changePercent.toFixed(2)}%
                      </span>
                    </div>
                  </td>

                  {/* 3. Market Bias Long term */}
                  <td className="py-2 px-1 whitespace-nowrap">
                    <span
                      className={`text-[11px] font-semibold ${
                        row.marketBiasLongTerm === 'Bullish'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {row.marketBiasLongTerm === 'Bullish' ? '▲ Bullish' : '▼ Bearish'}
                    </span>
                  </td>

                  {/* 4. Market Bias Short term */}
                  <td className="py-2 px-1 whitespace-nowrap">
                    <span
                      className={`text-[11px] font-semibold ${
                        row.marketBiasShortTerm === 'Bullish'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {row.marketBiasShortTerm === 'Bullish' ? '▲ Bullish' : '▼ Bearish'}
                    </span>
                  </td>

                  {/* 5. Alignment or Divergent */}
                  <td className="py-2 px-1 whitespace-nowrap">
                    <span
                      className={`text-[11px] font-semibold ${
                        isDivergent ? 'text-amber-700' : 'text-teal-700'
                      }`}
                    >
                      {isDivergent ? '⇄ Divergent' : '≡ Aligned'}
                    </span>
                  </td>

                  {/* 6. Twin Range Signal (Long / Short based on Short-Term Market Bias CEREBR) */}
                  <td className="py-2 px-1 whitespace-nowrap">
                    <div
                      className={`text-[11px] font-semibold leading-tight ${
                        row.twinRangeSignal === 'Long' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {row.twinRangeSignal === 'Long' ? '▲ Long' : '▼ Short'}
                      {row.twinRangeFreshSignal ? ' · New' : ''}
                    </div>
                    <div className="text-[10px] text-slate-500 leading-tight">
                      {stMatchesTwin ? 'ST Sync' : 'ST Counter'}
                    </div>
                  </td>

                  {/* 7. Daily EMA values and which is greater */}
                  <td className="py-2 px-1 whitespace-nowrap font-mono tabular-nums">
                    <div className="text-[10px] text-slate-700 leading-tight">
                      {formatCompactNum(row.ema10)} / {formatCompactNum(row.ema20)}
                    </div>
                    <div
                      className={`text-[10px] font-semibold leading-tight ${
                        ema10Gt ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {ema10Gt ? 'Fast > Slow' : 'Fast < Slow'}
                    </div>
                  </td>

                  {/* 8. BBWP status and value */}
                  <td className="py-2 px-1 whitespace-nowrap">
                    <div className="flex items-center gap-1 font-mono tabular-nums text-[11px] leading-tight">
                      <span className="font-semibold text-slate-900">
                        {row.bbwp.toFixed(1)}%
                      </span>
                      <span
                        className={row.bbwpSlopeUp ? 'text-emerald-700' : 'text-slate-400'}
                        title={row.bbwpSlopeUp ? 'Upward Sloping' : 'Downward / Flat'}
                      >
                        {row.bbwpSlopeUp ? '↗' : '↘'}
                      </span>
                    </div>
                    <div
                      className={`text-[10px] leading-tight ${
                        row.bbwpQualified
                          ? 'text-teal-700 font-semibold'
                          : row.bbwpStatus === 'High Volatility'
                            ? 'text-rose-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {shortBbwpStatus(row.bbwpStatus)}
                    </div>
                  </td>

                  {/* 9. PVO Value */}
                  <td className="py-2 px-1 whitespace-nowrap text-right font-mono tabular-nums">
                    <div
                      className={`font-semibold text-[11px] leading-tight ${
                        row.pvoPositive ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {row.pvo >= 0 ? '+' : ''}
                      {row.pvo.toFixed(2)}%
                    </div>
                    <div className="text-[10px] text-slate-500 leading-tight">
                      {row.pvoPositive ? 'Positive' : 'Negative'}
                    </div>
                  </td>

                  {/* 10. Daily RSI & Delta */}
                  <td className="py-2 px-1 whitespace-nowrap text-right font-mono tabular-nums">
                    <div className="font-semibold text-slate-900 text-[11px] leading-tight">
                      {row.rsi14.toFixed(2)}
                    </div>
                    <div
                      className={`text-[10px] leading-tight ${
                        row.deltaRsi14 >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatSigned(row.deltaRsi14)}
                    </div>
                  </td>

                  {/* 11. Daily ADX & Delta */}
                  <td className="py-2 px-1 whitespace-nowrap text-right font-mono tabular-nums">
                    <div className="font-semibold text-slate-900 text-[11px] leading-tight">
                      {row.adx14.toFixed(2)}
                    </div>
                    <div
                      className={`text-[10px] leading-tight ${
                        row.deltaAdx14 >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatSigned(row.deltaAdx14)}
                    </div>
                  </td>

                  {/* 12. Daily Choppiness & Delta */}
                  <td className="py-2 px-1 whitespace-nowrap text-right font-mono tabular-nums">
                    <div className="font-semibold text-slate-900 text-[11px] leading-tight">
                      {row.chop10.toFixed(2)}
                    </div>
                    <div
                      className={`text-[10px] leading-tight ${
                        row.deltaChop14 <= 0 ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {formatSigned(row.deltaChop14)}
                    </div>
                  </td>

                  {/* 13. Chart */}
                  <td className="py-2 px-1 whitespace-nowrap text-center">
                    <button
                      type="button"
                      onClick={() => onOpenChart(row)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <BarChart3 className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Chart</span>
                    </button>
                  </td>

                  {/* 14. Ask Gemini */}
                  <td className="py-2 pl-1 pr-3 whitespace-nowrap text-center">
                    <button
                      type="button"
                      onClick={() => onAskGemini(row)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-teal-700 hover:bg-teal-800 rounded transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Gemini</span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
