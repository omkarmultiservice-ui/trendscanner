import type {
  ChartPayload,
  ScanResponse,
  StockScanRow,
  TickerItem,
  UniverseCategory,
} from '../src/types/market.ts';
import { analyzeInstrumentBars, type RawBar } from './indicators.ts';
import { fetchNubraDailyBars, type NubraSession } from './nubra.ts';
import {
  findInstrument,
  getInstrumentsByUniverse,
  type UniverseInstrument,
} from './universe.ts';

interface CachedInstrumentAnalysis {
  row: StockScanRow;
  chartCandles: ChartPayload['candles'];
  source: 'nubra' | 'live_feed';
  fetchedAt: number;
}

const analysisCache = new Map<string, CachedInstrumentAnalysis>();
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedTicker: { items: TickerItem[]; fetchedAt: number } | null = null;
const TICKER_TTL_MS = 15 * 1000;

interface YahooChartJson {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

const YAHOO_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json',
};

async function fetchYahooChart(symbol: string, range = '2y'): Promise<YahooChartJson | null> {
  const encoded = encodeURIComponent(symbol);
  const urls = [
    `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=${range}&interval=1d&includePrePost=false`,
    `https://query2.finance.yahoo.com/v8/finance/chart/${encoded}?range=${range}&interval=1d&includePrePost=false`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: YAHOO_HEADERS,
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as YahooChartJson;
      if (json.chart?.result?.[0]) {
        return json;
      }
    } catch {
      // Try next endpoint
    }
  }
  return null;
}

function parseYahooBars(json: YahooChartJson): RawBar[] {
  const result = json.chart?.result?.[0];
  if (!result) return [];
  const timestamps = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0];
  if (!quote) return [];

  const bars: RawBar[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i] ?? 0;
    if (
      o === null ||
      o === undefined ||
      h === null ||
      h === undefined ||
      l === null ||
      l === undefined ||
      c === null ||
      c === undefined ||
      !Number.isFinite(c)
    ) {
      continue;
    }
    const tsMs = timestamps[i] * 1000;
    bars.push({
      date: new Date(tsMs).toISOString().slice(0, 10),
      timestampMs: tsMs,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: Number.isFinite(v) ? v : 0,
    });
  }
  return bars;
}

async function fetchYahooDailyBars(instrument: UniverseInstrument): Promise<RawBar[] | null> {
  for (const ySym of instrument.yahooSymbols) {
    const json = await fetchYahooChart(ySym, '5y');
    if (!json) continue;
    const bars = parseYahooBars(json);
    if (bars.length >= 40) return bars;
  }
  return null;
}

async function fetchAndAnalyzeInstrument(
  instrument: UniverseInstrument,
  nubraSession: NubraSession | null,
  forceRefresh = false,
): Promise<CachedInstrumentAnalysis | null> {
  const cacheKey = `${nubraSession ? 'nubra' : 'live'}:${instrument.symbol}`;
  const cached = analysisCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached;
  }

  let bars: RawBar[] | null = null;
  let source: 'nubra' | 'live_feed' = 'live_feed';

  if (nubraSession) {
    try {
      bars = await fetchNubraDailyBars(nubraSession, instrument);
      if (bars) source = 'nubra';
    } catch {
      bars = null;
    }
  }

  if (!bars) {
    bars = await fetchYahooDailyBars(instrument);
    source = 'live_feed';
  }

  if (!bars) return null;

  const analyzed = analyzeInstrumentBars(instrument, bars);
  if (!analyzed) return null;

  const entry: CachedInstrumentAnalysis = {
    row: analyzed.row,
    chartCandles: analyzed.chartCandles,
    source,
    fetchedAt: Date.now(),
  };
  analysisCache.set(cacheKey, entry);
  return entry;
}

async function runBatched<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    const settled = await Promise.all(slice.map((item) => worker(item)));
    results.push(...settled);
  }
  return results;
}

export async function scanUniverse(
  universe: UniverseCategory,
  nubraSession: NubraSession | null,
  options: { limit?: number; forceRefresh?: boolean } = {},
): Promise<ScanResponse> {
  const instruments = getInstrumentsByUniverse(universe);
  const limit = options.limit && options.limit > 0 ? Math.min(options.limit, instruments.length) : instruments.length;
  const targetList = instruments.slice(0, limit);

  const settled = await runBatched(targetList, 20, (inst) =>
    fetchAndAnalyzeInstrument(inst, nubraSession, options.forceRefresh ?? false),
  );

  const rows: StockScanRow[] = [];
  let usedNubra = false;
  for (const item of settled) {
    if (item) {
      rows.push(item.row);
      if (item.source === 'nubra') usedNubra = true;
    }
  }

  return {
    rows,
    universe,
    totalUniverseCount: instruments.length,
    scannedCount: rows.length,
    dataSource: usedNubra ? 'nubra' : 'live_feed',
    nubraConnected: Boolean(nubraSession),
    generatedAt: new Date().toISOString(),
  };
}

export async function getInstrumentChart(
  symbol: string,
  nubraSession: NubraSession | null,
): Promise<ChartPayload | null> {
  const inst = findInstrument(symbol);
  if (!inst) return null;
  const analyzed = await fetchAndAnalyzeInstrument(inst, nubraSession, false);
  if (!analyzed) return null;

  return {
    symbol: inst.symbol,
    name: inst.name,
    exchange: inst.exchange,
    candles: analyzed.chartCandles,
    weeklyPivots: analyzed.row.weeklyPivots,
    row: analyzed.row,
  };
}

function extractSpotAndPrev(json: YahooChartJson | null): { price: number; prevClose: number } | null {
  const res = json?.chart?.result?.[0];
  if (!res) return null;
  const bars = parseYahooBars(json!);
  const metaPrice = res.meta?.regularMarketPrice;
  const metaPrev = res.meta?.previousClose;

  if (bars.length >= 2) {
    const latest = bars[bars.length - 1].close;
    const yesterday = bars[bars.length - 2].close;
    return {
      price: typeof metaPrice === 'number' && Number.isFinite(metaPrice) ? metaPrice : latest,
      prevClose: typeof metaPrev === 'number' && Number.isFinite(metaPrev) ? metaPrev : yesterday,
    };
  }
  const fallbackPrev = metaPrev ?? res.meta?.chartPreviousClose;
  if (typeof metaPrice === 'number' && typeof fallbackPrev === 'number') {
    return { price: metaPrice, prevClose: fallbackPrev };
  }
  return null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function getMacroTicker(forceRefresh = false): Promise<TickerItem[]> {
  if (!forceRefresh && cachedTicker && Date.now() - cachedTicker.fetchedAt < TICKER_TTL_MS) {
    return cachedTicker.items;
  }

  const [
    niftyJson,
    bankNiftyJson,
    vixJson,
    dowJson,
    sp500Json,
    nasdaqJson,
    cboeVixJson,
    crudeJson,
    goldJson,
    silverJson,
    fxJson,
  ] = await Promise.all([
    fetchYahooChart('^NSEI', '5d'),
    fetchYahooChart('^NSEBANK', '5d'),
    fetchYahooChart('^INDIAVIX', '5d'),
    fetchYahooChart('^DJI', '5d'),
    fetchYahooChart('^GSPC', '5d'),
    fetchYahooChart('^IXIC', '5d'),
    fetchYahooChart('^VIX', '5d'),
    fetchYahooChart('CL=F', '5d'),
    fetchYahooChart('GC=F', '5d'),
    fetchYahooChart('SI=F', '5d'),
    fetchYahooChart('USDINR=X', '5d'),
  ]);

  const fx = extractSpotAndPrev(fxJson) ?? { price: 84.5, prevClose: 84.5 };
  const nifty = extractSpotAndPrev(niftyJson);
  const bankNifty = extractSpotAndPrev(bankNiftyJson);
  const vix = extractSpotAndPrev(vixJson);
  const dow = extractSpotAndPrev(dowJson);
  const sp500 = extractSpotAndPrev(sp500Json);
  const nasdaq = extractSpotAndPrev(nasdaqJson);
  const cboeVix = extractSpotAndPrev(cboeVixJson);
  const crude = extractSpotAndPrev(crudeJson);
  const gold = extractSpotAndPrev(goldJson);
  const silver = extractSpotAndPrev(silverJson);

  const items: TickerItem[] = [];

  if (nifty) {
    const chg = round2(nifty.price - nifty.prevClose);
    items.push({
      id: 'NIFTY_SPOT',
      label: 'NIFTY 50 Spot',
      unit: 'NSE',
      price: round2(nifty.price),
      change: chg,
      changePercent: nifty.prevClose ? round2((chg / nifty.prevClose) * 100) : 0,
      currency: 'PTS',
      source: 'NSE Live',
    });
  }

  if (bankNifty) {
    const chg = round2(bankNifty.price - bankNifty.prevClose);
    items.push({
      id: 'BANKNIFTY_SPOT',
      label: 'BANK NIFTY Spot',
      unit: 'NSE',
      price: round2(bankNifty.price),
      change: chg,
      changePercent: bankNifty.prevClose ? round2((chg / bankNifty.prevClose) * 100) : 0,
      currency: 'PTS',
      source: 'NSE Live',
    });
  }

  if (vix) {
    const chg = round2(vix.price - vix.prevClose);
    items.push({
      id: 'INDIA_VIX',
      label: 'INDIA VIX',
      unit: 'Volatility',
      price: round2(vix.price),
      change: chg,
      changePercent: vix.prevClose ? round2((chg / vix.prevClose) * 100) : 0,
      currency: 'PTS',
      source: 'NSE Live',
    });
  }

  if (dow) {
    const chg = round2(dow.price - dow.prevClose);
    items.push({
      id: 'DOW_JONES',
      label: 'Dow Jones',
      unit: 'US30',
      price: round2(dow.price),
      change: chg,
      changePercent: dow.prevClose ? round2((chg / dow.prevClose) * 100) : 0,
      currency: 'PTS',
      source: 'NYSE Live',
    });
  }

  if (sp500) {
    const chg = round2(sp500.price - sp500.prevClose);
    items.push({
      id: 'SP_500',
      label: 'S&P 500',
      unit: 'US500',
      price: round2(sp500.price),
      change: chg,
      changePercent: sp500.prevClose ? round2((chg / sp500.prevClose) * 100) : 0,
      currency: 'PTS',
      source: 'US Live',
    });
  }

  if (nasdaq) {
    const chg = round2(nasdaq.price - nasdaq.prevClose);
    items.push({
      id: 'NASDAQ',
      label: 'Nasdaq',
      unit: 'US100',
      price: round2(nasdaq.price),
      change: chg,
      changePercent: nasdaq.prevClose ? round2((chg / nasdaq.prevClose) * 100) : 0,
      currency: 'PTS',
      source: 'NASDAQ Live',
    });
  }

  if (cboeVix) {
    const chg = round2(cboeVix.price - cboeVix.prevClose);
    items.push({
      id: 'CBOE_VIX',
      label: 'CBOE VIX',
      unit: 'Volatility',
      price: round2(cboeVix.price),
      change: chg,
      changePercent: cboeVix.prevClose ? round2((chg / cboeVix.prevClose) * 100) : 0,
      currency: 'PTS',
      source: 'CBOE Live',
    });
  }

  if (crude) {
    const priceInr = round2(crude.price * fx.price);
    const prevInr = round2(crude.prevClose * fx.prevClose);
    const chg = round2(priceInr - prevInr);
    items.push({
      id: 'CRUDE_INR',
      label: 'Crude Oil',
      unit: '₹ / bbl',
      price: priceInr,
      change: chg,
      changePercent: prevInr ? round2((chg / prevInr) * 100) : 0,
      currency: 'INR',
      source: 'INR Parity',
    });
  }

  // 1 troy ounce = 31.1034768 grams -> Gold ₹ per 10g, Silver ₹ per 1kg
  const TROY_OZ_TO_GRAMS = 31.1034768;

  if (gold) {
    const priceInr = round2((gold.price * fx.price * 10) / TROY_OZ_TO_GRAMS);
    const prevInr = round2((gold.prevClose * fx.prevClose * 10) / TROY_OZ_TO_GRAMS);
    const chg = round2(priceInr - prevInr);
    items.push({
      id: 'GOLD_INR',
      label: 'Gold',
      unit: '₹ / 10g',
      price: priceInr,
      change: chg,
      changePercent: prevInr ? round2((chg / prevInr) * 100) : 0,
      currency: 'INR',
      source: 'INR Bullion',
    });
  }

  if (silver) {
    const priceInr = round2((silver.price * fx.price * 1000) / TROY_OZ_TO_GRAMS);
    const prevInr = round2((silver.prevClose * fx.prevClose * 1000) / TROY_OZ_TO_GRAMS);
    const chg = round2(priceInr - prevInr);
    items.push({
      id: 'SILVER_INR',
      label: 'Silver',
      unit: '₹ / kg',
      price: priceInr,
      change: chg,
      changePercent: prevInr ? round2((chg / prevInr) * 100) : 0,
      currency: 'INR',
      source: 'INR Bullion',
    });
  }

  if (items.length > 0) {
    cachedTicker = { items, fetchedAt: Date.now() };
  }
  return items;
}
