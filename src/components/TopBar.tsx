import type { UniverseCategory } from '../types/market';

interface TopBarProps {
  universe: UniverseCategory;
  onUniverseChange: (u: UniverseCategory) => void;
  brokerConnected: boolean;
  brokerAccountLabel: string | null;
  onOpenBroker: () => void;
  onDisconnectBroker: () => void;
}

const UNIVERSE_NAV: Array<{ id: UniverseCategory; label: string }> = [
  { id: 'all', label: 'All Universe' },
  { id: 'indices', label: 'Indices' },
  { id: 'fno', label: 'Nifty F&O' },
  { id: 'nifty500', label: 'Nifty 500' },
];

export function TopBar({
  universe,
  onUniverseChange,
  brokerConnected,
  brokerAccountLabel,
  onOpenBroker,
  onDisconnectBroker,
}: TopBarProps) {
  return (
    <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
      <a
        href="#top"
        className="font-display text-xl font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
      >
        TrendMismatch
      </a>

      <nav
        aria-label="Market Universe"
        className="flex items-center gap-5 sm:gap-7 overflow-x-auto"
      >
        {UNIVERSE_NAV.map((item) => {
          const active = universe === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onUniverseChange(item.id)}
              className={`py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                active
                  ? 'border-teal-600 text-slate-950 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-950 hover:border-slate-300'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="shrink-0 flex items-center gap-2">
        {brokerConnected && (
          <button
            type="button"
            onClick={onDisconnectBroker}
            className="px-3 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            Disconnect Broker
          </button>
        )}
        <button
          type="button"
          onClick={onOpenBroker}
          className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
            brokerConnected
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          {brokerConnected
            ? `Broker Connected (${brokerAccountLabel ?? 'Active'})`
            : 'Connect Broker'}
        </button>
      </div>
    </header>
  );
}
