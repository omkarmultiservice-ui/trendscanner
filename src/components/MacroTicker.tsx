import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { TickerItem } from '../types/market';

interface MacroTickerProps {
  items: TickerItem[];
  loading: boolean;
}

function formatTickerPrice(item: TickerItem): string {
  const formatted = item.price.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return item.currency === 'INR' ? `₹${formatted}` : formatted;
}

function formatChange(item: TickerItem): string {
  const sign = item.change >= 0 ? '+' : '-';
  const absChg = Math.abs(item.change).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const absPct = Math.abs(item.changePercent).toFixed(2);
  const prefix = item.currency === 'INR' ? '₹' : '';
  return `${sign}${prefix}${absChg} (${sign}${absPct}%)`;
}

function TickerSegment({ items }: { items: TickerItem[] }) {
  return (
    <div className="flex items-center shrink-0">
      {items.map((item) => {
        const up = item.change >= 0;
        return (
          <div
            key={item.id}
            className="flex items-center gap-3 px-6 py-2.5 border-r border-slate-800 whitespace-nowrap shrink-0"
          >
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
                {item.label}
              </span>
              <span className="text-[11px] text-slate-400">{item.unit}</span>
            </div>
            <span className="font-mono tabular-nums text-sm font-semibold text-white">
              {formatTickerPrice(item)}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 font-mono tabular-nums text-xs font-medium ${
                up ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {up ? (
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ArrowDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{formatChange(item)}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function MacroTicker({ items, loading }: MacroTickerProps) {
  if (loading && items.length === 0) {
    return (
      <div className="w-full bg-slate-950 text-slate-300 border-b border-slate-800 h-11 flex items-center px-6 text-xs font-mono">
        Loading Nifty, Bank Nifty, Dow Jones, S&amp;P 500, Nasdaq, VIX, and commodities macro ticker...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="w-full bg-slate-950 text-slate-400 border-b border-slate-800 h-11 flex items-center px-6 text-xs">
        Market ticker unavailable. Check network connection and refresh.
      </div>
    );
  }

  return (
    <div
      className="ticker-container w-full bg-slate-950 text-white border-b border-slate-800 overflow-hidden select-none"
      aria-label="Live Global Markets, Volatility & Commodities Macro Ticker"
    >
      <div className="ticker-track">
        <TickerSegment items={items} />
        <TickerSegment items={items} />
      </div>
    </div>
  );
}
