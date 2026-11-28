import { useCallback, useEffect, useMemo, useState } from 'react';
import { BrokerModal } from './components/BrokerModal';
import { ChartModal } from './components/ChartModal';
import { FilterBar } from './components/FilterBar';
import { GeminiModal } from './components/GeminiModal';
import { MacroTicker } from './components/MacroTicker';
import { ScannerTable, type SortField } from './components/ScannerTable';
import { TopBar } from './components/TopBar';
import type {
  AlignmentStatus,
  EmaFilterMode,
  NubraStatusResponse,
  ScanResponse,
  StockScanRow,
  TickerItem,
  TwinRangeSignal,
  UniverseCategory,
} from './types/market';

export default function App() {
  // Macro Ticker State
  const [tickerItems, setTickerItems] = useState<TickerItem[]>([]);
  const [tickerLoading, setTickerLoading] = useState(true);

  // Universe & Scan Data — vacant initially until Broker is connected
  const [universe, setUniverse] = useState<UniverseCategory>('all');
  const [rows, setRows] = useState<StockScanRow[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Top Rung Filters — Radio on Any EMA, all checkboxes unselected initially
  const [emaMode, setEmaMode] = useState<EmaFilterMode>('any');
  const [bbwpQualifiedOnly, setBbwpQualifiedOnly] = useState<boolean>(false);
  const [pvoPositiveOnly, setPvoPositiveOnly] = useState<boolean>(false);

  // Secondary Refinements
  const [alignmentFilter, setAlignmentFilter] = useState<'all' | AlignmentStatus>('all');
  const [twinRangeFilter, setTwinRangeFilter] = useState<'all' | TwinRangeSignal>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Sorting
  const [sortField, setSortField] = useState<SortField>('symbol');
  const [sortAsc, setSortAsc] = useState(true);

  // Broker Session (token held strictly in React memory)
  const [brokerToken, setBrokerToken] = useState<string | null>(null);
  const [brokerStatus, setBrokerStatus] = useState<NubraStatusResponse>({
    connected: false,
    env: 'PROD',
    deviceId: null,
    phoneMasked: null,
    refDataCount: 0,
  });
  const [brokerModalOpen, setBrokerModalOpen] = useState(false);
  const [chartRow, setChartRow] = useState<StockScanRow | null>(null);
  const [geminiRow, setGeminiRow] = useState<StockScanRow | null>(null);

  const fetchTicker = useCallback(async () => {
    try {
      const res = await fetch('/api/ticker');
      if (!res.ok) return;
      const json = (await res.json()) as { items?: TickerItem[] };
      if (Array.isArray(json.items)) {
        setTickerItems(json.items);
      }
    } finally {
      setTickerLoading(false);
    }
  }, []);

  const fetchBrokerStatus = useCallback(async (token: string | null) => {
    try {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/broker/status', {
        headers,
        credentials: 'include',
      });
      if (!res.ok) return null;
      const json = (await res.json()) as NubraStatusResponse;
      setBrokerStatus(json);
      return json;
    } catch {
      return null;
    }
  }, []);

  const runScan = useCallback(
    async (targetUniverse: UniverseCategory, forceRefresh = false, activeToken?: string | null) => {
      const token = activeToken !== undefined ? activeToken : brokerToken;
      setScanning(true);
      setScanError(null);
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      try {
        if (!forceRefresh && targetUniverse !== 'indices') {
          const fastParams = new URLSearchParams({
            universe: targetUniverse,
            limit: '55',
          });
          const fastRes = await fetch(`/api/scan?${fastParams.toString()}`, {
            headers,
            credentials: 'include',
          });
          if (fastRes.ok) {
            const fastData = (await fastRes.json()) as ScanResponse;
            setRows(fastData.rows);
          }
        }

        const fullParams = new URLSearchParams({ universe: targetUniverse });
        if (forceRefresh) fullParams.set('refresh', '1');
        const fullRes = await fetch(`/api/scan?${fullParams.toString()}`, {
          headers,
          credentials: 'include',
        });
        const fullData = (await fullRes.json()) as ScanResponse & { error?: string };
        if (!fullRes.ok) {
          throw new Error(fullData.error ?? 'Failed to scan market universe');
        }
        setRows(fullData.rows);
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Unable to fetch market scan');
      } finally {
        setScanning(false);
      }
    },
    [brokerToken],
  );

  useEffect(() => {
    void fetchTicker();
    const timer = setInterval(() => void fetchTicker(), 20_000);
    return () => clearInterval(timer);
  }, [fetchTicker]);

  useEffect(() => {
    let cancelled = false;
    fetchBrokerStatus(brokerToken).then((status) => {
      if (!cancelled && status?.connected) {
        void runScan(universe, false, brokerToken);
      } else if (!cancelled && !status?.connected) {
        setRows([]);
      }
    });
    const keepAlive = setInterval(() => {
      void fetchBrokerStatus(brokerToken);
    }, 5 * 60_000);
    return () => {
      cancelled = true;
      clearInterval(keepAlive);
    };
  }, [brokerToken, universe, fetchBrokerStatus, runScan]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(field === 'symbol');
    }
  };

  const handleResetFilters = () => {
    setEmaMode('any');
    setBbwpQualifiedOnly(false);
    setPvoPositiveOnly(false);
    setAlignmentFilter('all');
    setTwinRangeFilter('all');
    setSearchQuery('');
  };

  const handleBrokerLogout = async () => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'TrendMismatch',
    };
    if (brokerToken) headers.Authorization = `Bearer ${brokerToken}`;
    try {
      await fetch('/api/broker/logout', {
        method: 'POST',
        headers,
        credentials: 'include',
      });
    } finally {
      setBrokerToken(null);
      setBrokerStatus({
        connected: false,
        env: 'PROD',
        deviceId: null,
        phoneMasked: null,
        refDataCount: 0,
      });
      setRows([]);
      setScanError(null);
      setChartRow(null);
      setGeminiRow(null);
    }
  };

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = rows.filter((row) => {
      if (emaMode === 'ema10_gt_ema20' && !(row.ema10 > row.ema20)) return false;
      if (emaMode === 'ema10_lt_ema20' && !(row.ema10 < row.ema20)) return false;
      if (bbwpQualifiedOnly && !row.bbwpQualified) return false;
      if (pvoPositiveOnly && !row.pvoPositive) return false;
      if (alignmentFilter !== 'all' && row.alignment !== alignmentFilter) return false;
      if (twinRangeFilter !== 'all' && row.twinRangeSignal !== twinRangeFilter) return false;
      if (
        q &&
        !row.symbol.toLowerCase().includes(q) &&
        !row.name.toLowerCase().includes(q) &&
        !row.sector.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      if (sortField === 'symbol' && sortAsc && a.isIndex !== b.isIndex) {
        return a.isIndex ? -1 : 1;
      }
      let cmp = 0;
      switch (sortField) {
        case 'symbol':
          cmp = a.symbol.localeCompare(b.symbol);
          break;
        case 'price':
          cmp = a.price - b.price;
          break;
        case 'bbwp':
          cmp = a.bbwp - b.bbwp;
          break;
        case 'pvo':
          cmp = a.pvo - b.pvo;
          break;
        case 'rsi14':
          cmp = a.rsi14 - b.rsi14;
          break;
        case 'adx14':
          cmp = a.adx14 - b.adx14;
          break;
        case 'chop10':
          cmp = a.chop10 - b.chop10;
          break;
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [
    rows,
    emaMode,
    bbwpQualifiedOnly,
    pvoPositiveOnly,
    alignmentFilter,
    twinRangeFilter,
    searchQuery,
    sortField,
    sortAsc,
  ]);

  const summaryStats = useMemo(() => {
    let aligned = 0;
    let divergent = 0;
    let bbwpExp = 0;
    for (const r of filteredAndSortedRows) {
      if (r.alignment === 'Alignment') aligned += 1;
      else divergent += 1;
      if (r.bbwpQualified) bbwpExp += 1;
    }
    return { aligned, divergent, bbwpExp };
  }, [filteredAndSortedRows]);

  return (
    <div id="top" className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Fat Rotating Macro Ticker */}
      <MacroTicker items={tickerItems} loading={tickerLoading} />

      {/* Clean 3-Zone Header */}
      <TopBar
        universe={universe}
        onUniverseChange={setUniverse}
        brokerConnected={brokerStatus.connected}
        brokerAccountLabel={brokerStatus.phoneMasked}
        onOpenBroker={() => setBrokerModalOpen(true)}
        onDisconnectBroker={() => void handleBrokerLogout()}
      />

      {/* Top Rung Filters */}
      <FilterBar
        emaMode={emaMode}
        onEmaModeChange={setEmaMode}
        bbwpQualifiedOnly={bbwpQualifiedOnly}
        onBbwpQualifiedChange={setBbwpQualifiedOnly}
        pvoPositiveOnly={pvoPositiveOnly}
        onPvoPositiveChange={setPvoPositiveOnly}
        alignmentFilter={alignmentFilter}
        onAlignmentFilterChange={setAlignmentFilter}
        twinRangeFilter={twinRangeFilter}
        onTwinRangeFilterChange={setTwinRangeFilter}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        onResetFilters={handleResetFilters}
        onRefreshScan={() => {
          void fetchTicker();
          if (brokerStatus.connected) {
            void runScan(universe, true);
          }
        }}
        scanning={scanning}
        brokerConnected={brokerStatus.connected}
        filteredCount={filteredAndSortedRows.length}
        totalScanned={rows.length}
      />

      {/* Main Scanner Viewport */}
      <main className="flex-1 px-3 sm:px-4 lg:px-5 py-4 space-y-3 max-w-[1440px] w-full mx-auto">
        {brokerStatus.connected && (
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                <strong className="text-slate-950 font-mono tabular-nums">
                  {filteredAndSortedRows.length}
                </strong>{' '}
                Matches
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-amber-700 font-mono tabular-nums">
                  {summaryStats.divergent}
                </strong>{' '}
                Divergent
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-teal-700 font-mono tabular-nums">
                  {summaryStats.aligned}
                </strong>{' '}
                Aligned
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-emerald-700 font-mono tabular-nums">
                  {summaryStats.bbwpExp}
                </strong>{' '}
                BBWP Expanding
              </span>
            </div>
            <div className="text-slate-500">
              Market Bias CEREBR · Twin Range Filter · Weekly PP Scale
            </div>
          </div>
        )}

        {scanError && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
            {scanError}
          </div>
        )}

        <ScannerTable
          rows={filteredAndSortedRows}
          loading={scanning}
          brokerConnected={brokerStatus.connected}
          onOpenBroker={() => setBrokerModalOpen(true)}
          sortField={sortField}
          sortAsc={sortAsc}
          onSort={handleSort}
          onOpenChart={setChartRow}
          onAskGemini={setGeminiRow}
          onResetFilters={handleResetFilters}
        />
      </main>

      {/* Interactive Modals */}
      <ChartModal
        row={chartRow}
        brokerSessionToken={brokerToken}
        onClose={() => setChartRow(null)}
      />
      <GeminiModal row={geminiRow} onClose={() => setGeminiRow(null)} />
      <BrokerModal
        open={brokerModalOpen}
        status={brokerStatus}
        onClose={() => setBrokerModalOpen(false)}
        onAuthenticated={(token) => {
          setBrokerToken(token);
        }}
        onLogout={handleBrokerLogout}
      />
    </div>
  );
}
