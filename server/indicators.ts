import type {
  AlignmentStatus,
  BbwpStatus,
  BiasDirection,
  CandlePoint,
  StockScanRow,
  TwinRangeSignal,
  WeeklyPivotLevels,
} from '../src/types/market.ts';
import type { UniverseInstrument } from './universe.ts';

export interface RawBar {
  date: string;
  timestampMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeEmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length === 0) return out;
  const k = 2 / (period + 1);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function computeSmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) {
      out[i] = sum / period;
    }
  }
  return out;
}

function computeStdevSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += values[j];
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = values[j] - mean;
      sq += d * d;
    }
    out[i] = Math.sqrt(sq / period);
  }
  return out;
}

/**
 * Aggregates chronological daily OHLCV bars into ISO-week bars.
 */
export function aggregateWeeklyBars(bars: RawBar[]): RawBar[] {
  if (bars.length === 0) return [];
  const weekOrder: string[] = [];
  const weekMap = new Map<string, RawBar>();

  for (const b of bars) {
    const wk = getIsoWeekKey(b.timestampMs);
    const existing = weekMap.get(wk);
    if (!existing) {
      weekOrder.push(wk);
      weekMap.set(wk, {
        date: b.date,
        timestampMs: b.timestampMs,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      });
    } else {
      existing.high = Math.max(existing.high, b.high);
      existing.low = Math.min(existing.low, b.low);
      existing.close = b.close;
      existing.volume += b.volume;
      existing.date = b.date;
      existing.timestampMs = b.timestampMs;
    }
  }

  return weekOrder.map((wk) => weekMap.get(wk)!);
}

/**
 * Market Bias (CEREBR) by Professeur_X
 * Uses EMA-smoothed Heikin Ashi candles (`ha_len`, `ha_len2`) and oscillator smoothing (`osc_len`)
 * to determine directional market bias (`osc_bias = 100 * (c2 - o2)`, `osc_smooth = ema(osc_bias, osc_len)`).
 * Weekly Long-term: Period 100, Smoothing 100, Oscillator Period 7
 * Daily Short-term: Period 15, Smoothing 50, Oscillator Period 2
 */
export function computeMarketBiasCerebr(
  bars: RawBar[],
  haLen: number,
  haLen2: number,
  oscLen: number,
): {
  bias: BiasDirection[];
  oscBias: number[];
  oscSmooth: number[];
} {
  if (bars.length === 0) {
    return { bias: [], oscBias: [], oscSmooth: [] };
  }

  const opens = bars.map((b) => b.open);
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);
  const closes = bars.map((b) => b.close);

  const o = computeEmaSeries(opens, haLen) as number[];
  const h = computeEmaSeries(highs, haLen) as number[];
  const l = computeEmaSeries(lows, haLen) as number[];
  const c = computeEmaSeries(closes, haLen) as number[];

  const haClose: number[] = [];
  const haOpen: number[] = [];

  for (let i = 0; i < bars.length; i++) {
    const hc = (o[i] + h[i] + l[i] + c[i]) / 4;
    haClose.push(hc);
    if (i === 0) {
      haOpen.push((o[i] + c[i]) / 2);
    } else {
      haOpen.push((haOpen[i - 1] + haClose[i - 1]) / 2);
    }
  }

  const o2 = computeEmaSeries(haOpen, haLen2) as number[];
  const c2 = computeEmaSeries(haClose, haLen2) as number[];

  const oscBias = bars.map((_, i) => 100 * (c2[i] - o2[i]));
  const oscSmooth = computeEmaSeries(oscBias, oscLen) as number[];
  const bias: BiasDirection[] = bars.map((_, i) => (oscBias[i] >= 0 ? 'Bullish' : 'Bearish'));

  return { bias, oscBias, oscSmooth };
}

/**
 * Twin Range Filter by colinmck
 * Settings: Fast Period = 27, Fast Range Multiplier = 1.6,
 * Slow Period = 55, Slow Range Multiplier = 2.0.
 */
export function computeTwinRangeFilter(closes: number[]): {
  filtSeries: Array<number | null>;
  signals: TwinRangeSignal[];
  freshSignals: boolean[];
} {
  const n = closes.length;
  const filtSeries: Array<number | null> = new Array(n).fill(null);
  const signals: TwinRangeSignal[] = new Array(n).fill('Long');
  const freshSignals: boolean[] = new Array(n).fill(false);

  if (n < 2) {
    return { filtSeries, signals, freshSignals };
  }

  const smoothRng = (t: number, m: number): number[] => {
    const wper = t * 2 - 1;
    const absDiff = closes.map((val, i) => (i === 0 ? 0 : Math.abs(val - closes[i - 1])));
    const avrng = computeEmaSeries(absDiff, t) as number[];
    const smoothed = computeEmaSeries(avrng, wper) as number[];
    return smoothed.map((v) => v * m);
  };

  const fastPeriod = 27;
  const fastRangeMultiplier = 1.6;
  const slowPeriod = 55;
  const slowRangeMultiplier = 2.0;
  const smrng1 = smoothRng(fastPeriod, fastRangeMultiplier);
  const smrng2 = smoothRng(slowPeriod, slowRangeMultiplier);
  const smrng = smrng1.map((v, i) => (v + smrng2[i]) / 2);

  const filt: number[] = new Array(n).fill(closes[0]);
  let upward = 0;
  let downward = 0;
  let condIni = 0;

  for (let i = 0; i < n; i++) {
    const x = closes[i];
    const r = smrng[i];
    if (i === 0) {
      filt[i] = x;
    } else {
      const prev = filt[i - 1];
      if (x > prev) {
        filt[i] = x - r < prev ? prev : x - r;
      } else {
        filt[i] = x + r > prev ? prev : x + r;
      }
      if (filt[i] > prev) {
        upward += 1;
        downward = 0;
      } else if (filt[i] < prev) {
        downward += 1;
        upward = 0;
      }
    }

    const longCond = x > filt[i] && upward > 0;
    const shortCond = x < filt[i] && downward > 0;

    const prevCond = condIni;
    if (longCond) condIni = 1;
    else if (shortCond) condIni = -1;

    const isFreshLong = longCond && prevCond === -1;
    const isFreshShort = shortCond && prevCond === 1;

    filtSeries[i] = filt[i];
    signals[i] = condIni >= 0 ? 'Long' : 'Short';
    freshSignals[i] = isFreshLong || isFreshShort;
  }

  return { filtSeries, signals, freshSignals };
}

/**
 * BBWP (Bollinger Band Width Percentile) with 9 SMA Signal Line
 * Settings: Lookback = 100, Standard Deviation = 2.0, Basis = SMA(7).
 */
export function computeBbwpSeries(closes: number[]): {
  bbwpSeries: Array<number | null>;
  bbwpSma9Series: Array<number | null>;
} {
  const bbLength = 7;
  const bbMult = 2.0;
  const lookback = 100;
  const n = closes.length;

  const basis = computeSmaSeries(closes, bbLength);
  const stdev = computeStdevSeries(closes, bbLength);

  const bbw: Array<number | null> = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const b = basis[i];
    const s = stdev[i];
    if (b !== null && s !== null && b !== 0) {
      bbw[i] = (2 * bbMult * s) / b;
    }
  }

  const bbwpSeries: Array<number | null> = new Array(n).fill(null);
  for (let i = bbLength; i < n; i++) {
    const cur = bbw[i];
    if (cur === null) continue;
    let validCount = 0;
    let leCount = 0;
    const start = Math.max(0, i - lookback);
    for (let j = start; j < i; j++) {
      const past = bbw[j];
      if (past !== null) {
        validCount += 1;
        if (past <= cur) leCount += 1;
      }
    }
    bbwpSeries[i] = validCount > 0 ? (leCount / validCount) * 100 : null;
  }

  const bbwpSma9Series: Array<number | null> = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (i < 8) continue;
    let sum = 0;
    let cnt = 0;
    for (let j = i - 8; j <= i; j++) {
      if (bbwpSeries[j] !== null) {
        sum += bbwpSeries[j]!;
        cnt += 1;
      }
    }
    if (cnt === 9) {
      bbwpSma9Series[i] = sum / 9;
    }
  }

  return { bbwpSeries, bbwpSma9Series };
}

function classifyBbwp(
  bbwp: number,
  bbwpPrev: number,
  sma9: number,
): { status: BbwpStatus; qualified: boolean; slopeUp: boolean; aboveSma9: boolean; crossedUp: boolean } {
  const slopeUp = bbwp > bbwpPrev;
  const aboveSma9 = bbwp >= sma9;
  const crossedUp = bbwp >= sma9 && bbwpPrev <= sma9;
  const qualified = bbwp >= 0 && bbwp <= 50 && slopeUp && (aboveSma9 || crossedUp);

  let status: BbwpStatus = 'Neutral';
  if (bbwp <= 25 && slopeUp && aboveSma9) {
    status = 'Early Expansion';
  } else if (bbwp > 25 && bbwp <= 50 && slopeUp && aboveSma9) {
    status = 'Mid Expansion';
  } else if (bbwp <= 15) {
    status = 'Squeeze';
  } else if (bbwp > 80) {
    status = 'High Volatility';
  } else if (!slopeUp) {
    status = 'Contracting';
  }

  return { status, qualified, slopeUp, aboveSma9, crossedUp };
}

/**
 * Percentage Volume Oscillator (Daily PVO 12, 26, 9)
 */
export function computePvo(volumes: number[]): { pvo: number; pvoSignal: number } {
  if (volumes.length < 2) return { pvo: 0, pvoSignal: 0 };
  const safeVol = volumes.map((v) => (v > 0 ? v : 1));
  const fastPeriod = 12;
  const slowPeriod = 26;
  const signalPeriod = 9;
  const fastEma = computeEmaSeries(safeVol, fastPeriod) as number[];
  const slowEma = computeEmaSeries(safeVol, slowPeriod) as number[];
  const pvoSeries = safeVol.map((_, i) => (slowEma[i] !== 0 ? ((fastEma[i] - slowEma[i]) / slowEma[i]) * 100 : 0));
  const signalSeries = computeEmaSeries(pvoSeries, signalPeriod) as number[];
  const last = pvoSeries.length - 1;
  return {
    pvo: round2(pvoSeries[last]),
    pvoSignal: round2(signalSeries[last]),
  };
}

/**
 * Wilder's RSI(14) series
 */
export function computeRsiSeries(closes: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }
  avgGain /= period;
  avgLoss /= period;

  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/**
 * Wilder's ADX(14) series
 */
export function computeAdxSeries(bars: RawBar[], period = 14): Array<number | null> {
  const n = bars.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (n < period * 2 + 1) return out;

  const tr: number[] = new Array(n).fill(0);
  const plusDm: number[] = new Array(n).fill(0);
  const minusDm: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const upMove = bars[i].high - bars[i - 1].high;
    const downMove = bars[i - 1].low - bars[i].low;
    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close),
    );
  }

  let smoothTr = 0;
  let smoothPlus = 0;
  let smoothMinus = 0;
  for (let i = 1; i <= period; i++) {
    smoothTr += tr[i];
    smoothPlus += plusDm[i];
    smoothMinus += minusDm[i];
  }

  const dx: number[] = new Array(n).fill(0);
  for (let i = period; i < n; i++) {
    if (i > period) {
      smoothTr = smoothTr - smoothTr / period + tr[i];
      smoothPlus = smoothPlus - smoothPlus / period + plusDm[i];
      smoothMinus = smoothMinus - smoothMinus / period + minusDm[i];
    }
    const plusDi = smoothTr === 0 ? 0 : (smoothPlus / smoothTr) * 100;
    const minusDi = smoothTr === 0 ? 0 : (smoothMinus / smoothTr) * 100;
    const sumDi = plusDi + minusDi;
    dx[i] = sumDi === 0 ? 0 : (Math.abs(plusDi - minusDi) / sumDi) * 100;
  }

  let adxSum = 0;
  for (let i = period; i < period * 2; i++) {
    adxSum += dx[i];
  }
  let adx = adxSum / period;
  out[period * 2 - 1] = adx;

  for (let i = period * 2; i < n; i++) {
    adx = (adx * (period - 1) + dx[i]) / period;
    out[i] = adx;
  }

  return out;
}

/**
 * Choppiness Index (period = 10 or 14)
 * CHOP(n) = 100 * LOG10( SUM(ATR(1), n) / (MaxHigh(n) - MinLow(n)) ) / LOG10(n)
 */
export function computeChoppinessSeries(bars: RawBar[], period: number): Array<number | null> {
  const n = bars.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (n <= period) return out;

  const tr: number[] = new Array(n).fill(0);
  tr[0] = bars[0].high - bars[0].low;
  for (let i = 1; i < n; i++) {
    tr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close),
    );
  }

  const denom = Math.log10(period);
  for (let i = period - 1; i < n; i++) {
    let atrSum = 0;
    let maxH = -Infinity;
    let minL = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      atrSum += tr[j];
      if (bars[j].high > maxH) maxH = bars[j].high;
      if (bars[j].low < minL) minL = bars[j].low;
    }
    const range = maxH - minL;
    if (range > 0 && atrSum > 0) {
      out[i] = Math.min(100, Math.max(0, (100 * Math.log10(atrSum / range)) / denom));
    } else {
      out[i] = 50;
    }
  }

  return out;
}

function getIsoWeekKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Computes Standard Floor Weekly Pivot Points (PP, R1..R3, S1..S3) from the previous completed week
 * and classifies where current price lies on the scale.
 */
export function computeWeeklyPivots(bars: RawBar[], currentPrice: number): WeeklyPivotLevels {
  const weekMap = new Map<string, { high: number; low: number; close: number; ts: number }>();

  for (const b of bars) {
    const wk = getIsoWeekKey(b.timestampMs);
    const existing = weekMap.get(wk);
    if (!existing) {
      weekMap.set(wk, { high: b.high, low: b.low, close: b.close, ts: b.timestampMs });
    } else {
      existing.high = Math.max(existing.high, b.high);
      existing.low = Math.min(existing.low, b.low);
      existing.close = b.close;
      existing.ts = b.timestampMs;
    }
  }

  const weeks = Array.from(weekMap.values()).sort((a, b) => a.ts - b.ts);
  const prevWeek = weeks.length >= 2 ? weeks[weeks.length - 2] : weeks[weeks.length - 1];

  const H = prevWeek.high;
  const L = prevWeek.low;
  const C = prevWeek.close;

  const pp = (H + L + C) / 3;
  const r1 = 2 * pp - L;
  const s1 = 2 * pp - H;
  const r2 = pp + (H - L);
  const s2 = pp - (H - L);
  const r3 = H + 2 * (pp - L);
  const s3 = L - 2 * (H - pp);

  const span = Math.max(0.01, r3 - s3);
  const rawPct = ((currentPrice - s3) / span) * 100;
  const scalePercent = Math.min(100, Math.max(0, round2(rawPct)));

  let zoneKey: WeeklyPivotLevels['zoneKey'] = 'PP_R1';
  let positionLabel = 'Near Weekly Pivot (PP)';

  const pctBetween = (low: number, high: number): number =>
    high > low ? Math.round(((currentPrice - low) / (high - low)) * 100) : 50;

  if (currentPrice < s3) {
    zoneKey = 'BELOW_S3';
    positionLabel = `Below S3 (${round2(((s3 - currentPrice) / s3) * 100)}% under S3)`;
  } else if (currentPrice < s2) {
    zoneKey = 'S3_S2';
    positionLabel = `S3 – S2 (${pctBetween(s3, s2)}% toward S2)`;
  } else if (currentPrice < s1) {
    zoneKey = 'S2_S1';
    positionLabel = `S2 – S1 (${pctBetween(s2, s1)}% toward S1)`;
  } else if (currentPrice < pp) {
    zoneKey = 'S1_PP';
    positionLabel = `S1 – PP (${pctBetween(s1, pp)}% toward PP)`;
  } else if (currentPrice < r1) {
    zoneKey = 'PP_R1';
    positionLabel = `PP – R1 (${pctBetween(pp, r1)}% toward R1)`;
  } else if (currentPrice < r2) {
    zoneKey = 'R1_R2';
    positionLabel = `R1 – R2 (${pctBetween(r1, r2)}% toward R2)`;
  } else if (currentPrice <= r3) {
    zoneKey = 'R2_R3';
    positionLabel = `R2 – R3 (${pctBetween(r2, r3)}% toward R3)`;
  } else {
    zoneKey = 'ABOVE_R3';
    positionLabel = `Above R3 (+${round2(((currentPrice - r3) / r3) * 100)}% over R3)`;
  }

  return {
    pp: round2(pp),
    r1: round2(r1),
    r2: round2(r2),
    r3: round2(r3),
    s1: round2(s1),
    s2: round2(s2),
    s3: round2(s3),
    prevWeekHigh: round2(H),
    prevWeekLow: round2(L),
    prevWeekClose: round2(C),
    positionLabel,
    zoneKey,
    scalePercent,
  };
}

export function analyzeInstrumentBars(
  instrument: UniverseInstrument,
  bars: RawBar[],
): { row: StockScanRow; chartCandles: CandlePoint[] } | null {
  if (bars.length < 40) return null;

  const lastIdx = bars.length - 1;
  const prevIdx = bars.length - 2;
  const closes = bars.map((b) => b.close);
  const volumes = bars.map((b) => b.volume);

  const ema10Series = computeEmaSeries(closes, 10);
  const ema20Series = computeEmaSeries(closes, 20);
  const weeklyBars = aggregateWeeklyBars(bars);
  const longTermWeeklyCerebr = computeMarketBiasCerebr(weeklyBars, 100, 100, 7);
  const shortTermDailyCerebr = computeMarketBiasCerebr(bars, 15, 50, 2);
  const twinRange = computeTwinRangeFilter(closes);
  const { bbwpSeries, bbwpSma9Series } = computeBbwpSeries(closes);
  const { pvo, pvoSignal } = computePvo(volumes);
  const rsiSeries = computeRsiSeries(closes, 14);
  const adxSeries = computeAdxSeries(bars, 14);
  const chop10Series = computeChoppinessSeries(bars, 10);
  const chop14Series = computeChoppinessSeries(bars, 14);

  const currentPrice = round2(bars[lastIdx].close);
  const prevClose = round2(bars[prevIdx].close);
  const change = round2(currentPrice - prevClose);
  const changePercent = prevClose !== 0 ? round2((change / prevClose) * 100) : 0;

  const ema10 = round2(ema10Series[lastIdx] ?? currentPrice);
  const ema20 = round2(ema20Series[lastIdx] ?? currentPrice);

  const marketBiasLongTerm: BiasDirection =
    longTermWeeklyCerebr.bias[longTermWeeklyCerebr.bias.length - 1] ?? 'Bullish';
  const marketBiasShortTerm: BiasDirection = shortTermDailyCerebr.bias[lastIdx];
  const alignment: AlignmentStatus =
    marketBiasLongTerm === marketBiasShortTerm ? 'Alignment' : 'Divergent';

  // Twin Range Filter signal aligned with short-term Market Bias context
  const rawTwinSignal = twinRange.signals[lastIdx];
  const twinRangeSignal: TwinRangeSignal =
    marketBiasShortTerm === 'Bullish' && rawTwinSignal === 'Long'
      ? 'Long'
      : marketBiasShortTerm === 'Bearish' && rawTwinSignal === 'Short'
        ? 'Short'
        : rawTwinSignal;

  const bbwp = round2(bbwpSeries[lastIdx] ?? 50);
  const bbwpPrev = round2(bbwpSeries[prevIdx] ?? bbwp);
  const bbwpSma9 = round2(bbwpSma9Series[lastIdx] ?? bbwp);
  const bbwpMeta = classifyBbwp(bbwp, bbwpPrev, bbwpSma9);

  const rsiToday = round2(rsiSeries[lastIdx] ?? 50);
  const rsiYesterday = round2(rsiSeries[prevIdx] ?? rsiToday);
  const deltaRsi14 = round2(rsiToday - rsiYesterday);

  const adxToday = round2(adxSeries[lastIdx] ?? 20);
  const adxYesterday = round2(adxSeries[prevIdx] ?? adxToday);
  const deltaAdx14 = round2(adxToday - adxYesterday);

  const chop10Today = round2(chop10Series[lastIdx] ?? 50);
  const chop14Today = round2(chop14Series[lastIdx] ?? 50);
  const chop14Yesterday = round2(chop14Series[prevIdx] ?? chop14Today);
  const deltaChop14 = round2(chop14Today - chop14Yesterday);

  const weeklyPivots = computeWeeklyPivots(bars, currentPrice);

  const row: StockScanRow = {
    symbol: instrument.symbol,
    name: instrument.name,
    sector: instrument.sector,
    exchange: instrument.exchange,
    isIndex: instrument.isIndex,
    isFno: instrument.isFno,
    isNifty500: instrument.isNifty500,
    price: currentPrice,
    prevClose,
    change,
    changePercent,
    volume: bars[lastIdx].volume,
    marketBiasLongTerm,
    marketBiasShortTerm,
    alignment,
    twinRangeSignal,
    twinRangeFreshSignal: twinRange.freshSignals[lastIdx],
    twinRangeFilterLevel: round2(twinRange.filtSeries[lastIdx] ?? currentPrice),
    ema10,
    ema20,
    emaComparison: ema10 >= ema20 ? 'EMA10 > EMA20' : 'EMA10 < EMA20',
    bbwp,
    bbwpSma9,
    bbwpPrev,
    bbwpSlopeUp: bbwpMeta.slopeUp,
    bbwpAboveSma9: bbwpMeta.aboveSma9,
    bbwpCrossedAboveSma9: bbwpMeta.crossedUp,
    bbwpStatus: bbwpMeta.status,
    bbwpQualified: bbwpMeta.qualified,
    pvo,
    pvoSignal,
    pvoPositive: pvo > 0,
    rsi14: rsiToday,
    deltaRsi14,
    adx14: adxToday,
    deltaAdx14,
    chop10: chop10Today,
    chop14: chop14Today,
    deltaChop14,
    weeklyPivots,
    lastUpdated: new Date().toISOString(),
  };

  // Return last 90 bars for interactive chart rendering
  const sliceStart = Math.max(0, bars.length - 90);
  const chartCandles: CandlePoint[] = [];
  for (let i = sliceStart; i < bars.length; i++) {
    chartCandles.push({
      date: bars[i].date,
      open: round2(bars[i].open),
      high: round2(bars[i].high),
      low: round2(bars[i].low),
      close: round2(bars[i].close),
      volume: bars[i].volume,
      ema10: ema10Series[i] !== null ? round2(ema10Series[i]!) : null,
      ema20: ema20Series[i] !== null ? round2(ema20Series[i]!) : null,
      twinRangeFilt: twinRange.filtSeries[i] !== null ? round2(twinRange.filtSeries[i]!) : null,
      bbwp: bbwpSeries[i] !== null ? round2(bbwpSeries[i]!) : null,
      bbwpSma9: bbwpSma9Series[i] !== null ? round2(bbwpSma9Series[i]!) : null,
    });
  }

  return { row, chartCandles };
}
