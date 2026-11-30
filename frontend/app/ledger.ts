export type Strategy = "buy_and_hold" | "sma_crossover" | "rsi" | "macd" | "bollinger_bands" | "monthly_sma";

export type TickerInfo = { symbol: string; name: string };
type EquityPoint = { date: string; value: number };
type DrawdownPoint = { date: string; drawdown_pct: number };
type PricePoint = { date: string; close: number };
type Trade = { date: string; action: "BUY" | "SELL"; price: number; shares: number };
type AnnualReturn = { year: number; return_pct: number };
type MonthlyReturn = { year: number; month: number; return_pct: number };

export type BacktestResult = {
  symbol: string;
  strategy: string;
  strategy_label: string;
  starting_value: number;
  ending_value: number;
  total_return_pct: number;
  cagr_pct: number;
  max_drawdown_pct: number;
  sharpe_ratio: number;
  win_rate_pct: number | null;
  equity_curve: EquityPoint[];
  drawdown_curve: DrawdownPoint[];
  annual_returns: AnnualReturn[];
  monthly_returns: MonthlyReturn[];
  price_history: PricePoint[];
  trades: Trade[];
  trade_count: number;
};

export const ALL_STRATEGIES: Strategy[] = [
  "buy_and_hold",
  "sma_crossover",
  "rsi",
  "macd",
  "bollinger_bands",
  "monthly_sma",
];

export const STRATEGY_LABELS: Record<Strategy, string> = {
  buy_and_hold: "Buy & Hold",
  sma_crossover: "SMA Crossover",
  rsi: "RSI",
  macd: "MACD",
  bollinger_bands: "Bollinger Bands",
  monthly_sma: "Monthly SMA",
};

export const STRATEGY_COLORS: Record<string, string> = {
  buy_and_hold: "var(--series-blue)",
  sma_crossover: "var(--series-amber)",
  rsi: "var(--series-violet)",
  macd: "var(--series-aqua)",
  bollinger_bands: "var(--series-rose)",
  monthly_sma: "var(--series-moss)",
};

export type Comparison = {
  symbol: string;
  start_date: string | null;
  end_date: string | null;
  starting_cash: number;
  strategies: Strategy[];
};

export type SingleRun = Omit<Comparison, "strategies"> & {
  strategy: Strategy;
  short_window: number;
  long_window: number;
  rsi_window: number;
  oversold: number;
  overbought: number;
  macd_fast: number;
  macd_slow: number;
  macd_signal: number;
  bb_window: number;
  bb_std: number;
  monthly_sma_window: number;
};

export type SavedRun = { id: number; created_at: string } & (
  { kind: "compare"; parameters: Comparison } | { kind: "backtest"; parameters: SingleRun }
);

export const defaults: Comparison = {
  symbol: "AAPL",
  start_date: "2020-01-01",
  end_date: "2025-11-20",
  starting_cash: 10000,
  strategies: ALL_STRATEGIES,
};

export const currency = (value: number) =>
  value.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const percent = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, { cache: "no-store", ...init });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const detail = Array.isArray(body.detail)
      ? body.detail.map((issue: { msg: string }) => issue.msg.replace(/^Value error, /, "")).join(" ")
      : body.detail;
    throw new Error(detail || `Request failed (${response.status}). Please try again.`);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export function post<T>(path: string, body: Comparison | SingleRun, signal?: AbortSignal) {
  return api<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}
