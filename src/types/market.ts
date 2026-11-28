export type UniverseCategory = 'all' | 'indices' | 'fno' | 'nifty500';

export type EmaFilterMode = 'ema10_gt_ema20' | 'ema10_lt_ema20' | 'any';

export type BiasDirection = 'Bullish' | 'Bearish';

export type AlignmentStatus = 'Alignment' | 'Divergent';

export type TwinRangeSignal = 'Long' | 'Short';

export type BbwpStatus =
  | 'Early Expansion'
  | 'Mid Expansion'
  | 'Squeeze'
  | 'High Volatility'
  | 'Contracting'
  | 'Neutral';

export interface TickerItem {
  id: string;
  label: string;
  unit: string;
  price: number;
  change: number;
  changePercent: number;
  currency: 'INR' | 'PTS';
  source: string;
}

export interface WeeklyPivotLevels {
  pp: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
  prevWeekHigh: number;
  prevWeekLow: number;
  prevWeekClose: number;
  positionLabel: string;
  zoneKey: 'BELOW_S3' | 'S3_S2' | 'S2_S1' | 'S1_PP' | 'PP_R1' | 'R1_R2' | 'R2_R3' | 'ABOVE_R3';
  scalePercent: number;
}

export interface StockScanRow {
  symbol: string;
  name: string;
  sector: string;
  exchange: 'NSE' | 'BSE';
  isIndex: boolean;
  isFno: boolean;
  isNifty500: boolean;
  price: number;
  prevClose: number;
  change: number;
  changePercent: number;
  volume: number;
  marketBiasLongTerm: BiasDirection;
  marketBiasShortTerm: BiasDirection;
  alignment: AlignmentStatus;
  twinRangeSignal: TwinRangeSignal;
  twinRangeFreshSignal: boolean;
  twinRangeFilterLevel: number;
  ema10: number;
  ema20: number;
  emaComparison: 'EMA10 > EMA20' | 'EMA10 < EMA20';
  bbwp: number;
  bbwpSma9: number;
  bbwpPrev: number;
  bbwpSlopeUp: boolean;
  bbwpAboveSma9: boolean;
  bbwpCrossedAboveSma9: boolean;
  bbwpStatus: BbwpStatus;
  bbwpQualified: boolean;
  pvo: number;
  pvoSignal: number;
  pvoPositive: boolean;
  rsi14: number;
  deltaRsi14: number;
  adx14: number;
  deltaAdx14: number;
  chop10: number;
  chop14: number;
  deltaChop14: number;
  weeklyPivots: WeeklyPivotLevels;
  lastUpdated: string;
}

export interface CandlePoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  ema10: number | null;
  ema20: number | null;
  twinRangeFilt: number | null;
  bbwp: number | null;
  bbwpSma9: number | null;
}

export interface ChartPayload {
  symbol: string;
  name: string;
  exchange: 'NSE' | 'BSE';
  candles: CandlePoint[];
  weeklyPivots: WeeklyPivotLevels;
  row: StockScanRow;
}

export interface ScanResponse {
  rows: StockScanRow[];
  universe: UniverseCategory;
  totalUniverseCount: number;
  scannedCount: number;
  dataSource: 'nubra' | 'live_feed';
  nubraConnected: boolean;
  generatedAt: string;
}

export interface NubraStatusResponse {
  connected: boolean;
  env: 'PROD' | 'UAT';
  deviceId: string | null;
  phoneMasked: string | null;
  refDataCount: number;
}

export interface GeminiAnalysisResponse {
  symbol: string;
  summary: string;
  weeklyScaleInsight: string;
  biasAndTwinRangeTakeaway: string;
  volatilityAndMomentum: string;
  keyLevels: {
    immediateSupport: number;
    pivotPoint: number;
    immediateResistance: number;
  };
  generatedAt: string;
}
