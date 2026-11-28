import { RotateCw, Search } from 'lucide-react';
import type { AlignmentStatus, EmaFilterMode, TwinRangeSignal } from '../types/market';

interface FilterBarProps {
  emaMode: EmaFilterMode;
  onEmaModeChange: (mode: EmaFilterMode) => void;
  bbwpQualifiedOnly: boolean;
  onBbwpQualifiedChange: (checked: boolean) => void;
  pvoPositiveOnly: boolean;
  onPvoPositiveChange: (checked: boolean) => void;
  alignmentFilter: 'all' | AlignmentStatus;
  onAlignmentFilterChange: (val: 'all' | AlignmentStatus) => void;
  twinRangeFilter: 'all' | TwinRangeSignal;
  onTwinRangeFilterChange: (val: 'all' | TwinRangeSignal) => void;
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  onResetFilters: () => void;
  onRefreshScan: () => void;
  scanning: boolean;
  brokerConnected: boolean;
  filteredCount: number;
  totalScanned: number;
}

export function FilterBar({
  emaMode,
  onEmaModeChange,
  bbwpQualifiedOnly,
  onBbwpQualifiedChange,
  pvoPositiveOnly,
  onPvoPositiveChange,
  alignmentFilter,
  onAlignmentFilterChange,
  twinRangeFilter,
  onTwinRangeFilterChange,
  searchQuery,
  onSearchQueryChange,
  onResetFilters,
  onRefreshScan,
  scanning,
  brokerConnected,
  filteredCount,
  totalScanned,
}: FilterBarProps) {
  return (
    <section
      aria-label="Technical Scanner Filters"
      className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-4 space-y-4"
    >
      {/* Top Rung Primary Filters — zero parameter values exposed */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          {/* 1. Daily EMA Filter Radio Group */}
          <fieldset className="flex flex-wrap items-center gap-4">
            <legend className="sr-only">Daily EMA Filter</legend>
            <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
              EMA Filter:
            </span>
            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer whitespace-nowrap min-h-[36px]">
              <input
                type="radio"
                name="emaFilter"
                value="ema10_gt_ema20"
                checked={emaMode === 'ema10_gt_ema20'}
                onChange={() => onEmaModeChange('ema10_gt_ema20')}
                className="w-4 h-4 accent-teal-600 cursor-pointer"
              />
              <span>Daily EMA Fast &gt; Slow</span>
            </label>

            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer whitespace-nowrap min-h-[36px]">
              <input
                type="radio"
                name="emaFilter"
                value="ema10_lt_ema20"
                checked={emaMode === 'ema10_lt_ema20'}
                onChange={() => onEmaModeChange('ema10_lt_ema20')}
                className="w-4 h-4 accent-teal-600 cursor-pointer"
              />
              <span>Daily EMA Fast &lt; Slow</span>
            </label>

            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer whitespace-nowrap min-h-[36px]">
              <input
                type="radio"
                name="emaFilter"
                value="any"
                checked={emaMode === 'any'}
                onChange={() => onEmaModeChange('any')}
                className="w-4 h-4 accent-teal-600 cursor-pointer"
              />
              <span className="font-medium">Any EMA</span>
            </label>
          </fieldset>

          <div className="hidden lg:block h-5 w-px bg-slate-200" aria-hidden="true" />

          {/* 2. BBWP Expansion Checkbox */}
          <label className="inline-flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer whitespace-nowrap min-h-[36px]">
            <input
              type="checkbox"
              checked={bbwpQualifiedOnly}
              onChange={(e) => onBbwpQualifiedChange(e.target.checked)}
              className="w-4 h-4 rounded accent-teal-600 cursor-pointer shrink-0"
            />
            <span>BBWP Expansion</span>
          </label>

          {/* 3. PVO Positive Checkbox */}
          <label className="inline-flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer whitespace-nowrap min-h-[36px]">
            <input
              type="checkbox"
              checked={pvoPositiveOnly}
              onChange={(e) => onPvoPositiveChange(e.target.checked)}
              className="w-4 h-4 rounded accent-teal-600 cursor-pointer shrink-0"
            />
            <span>PVO Positive</span>
          </label>
        </div>

        {/* Refresh Scan Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onRefreshScan}
            disabled={scanning || !brokerConnected}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCw
              className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{scanning ? 'Scanning...' : 'Refresh Scan'}</span>
          </button>
        </div>
      </div>

      {/* Secondary Refinements & Summary Row */}
      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Search Input */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Search symbol or sector..."
              aria-label="Search symbol, company name, or sector"
              className="pl-9 pr-3 py-1.5 w-60 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
            />
          </div>

          {/* Alignment / Divergent Segmented Filter */}
          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            role="group"
            aria-label="Market Bias Alignment Filter"
          >
            {(['all', 'Divergent', 'Alignment'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onAlignmentFilterChange(opt)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  alignmentFilter === opt
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {opt === 'all' ? 'All Bias' : opt}
              </button>
            ))}
          </div>

          {/* Twin Range Signal Segmented Filter */}
          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            role="group"
            aria-label="Twin Range Filter Signal"
          >
            {(['all', 'Long', 'Short'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onTwinRangeFilterChange(opt)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  twinRangeFilter === opt
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {opt === 'all' ? 'All Signals' : `Twin ${opt}`}
              </button>
            ))}
          </div>

          {(emaMode !== 'any' ||
            bbwpQualifiedOnly ||
            pvoPositiveOnly ||
            alignmentFilter !== 'all' ||
            twinRangeFilter !== 'all' ||
            searchQuery.trim() !== '') && (
            <button
              type="button"
              onClick={onResetFilters}
              className="px-2.5 py-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
          <span>
            Showing <strong className="text-slate-900">{filteredCount}</strong> of{' '}
            {totalScanned}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {brokerConnected ? 'Broker Connected' : 'Broker Disconnected'}
          </span>
        </div>
      </div>
    </section>
  );
}
