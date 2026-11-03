"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Brush,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

type Strategy = "buy_and_hold" | "sma_crossover" | "rsi";

type EquityPoint = { date: string; value: number };
type DrawdownPoint = { date: string; drawdown_pct: number };
type PricePoint = { date: string; close: number };
type Trade = { date: string; action: "BUY" | "SELL"; price: number; shares: number };

type BacktestResult = {
  symbol: string;
  strategy: string;
  starting_value: number;
  ending_value: number;
  total_return_pct: number;
  max_drawdown_pct: number;
  equity_curve: EquityPoint[];
  drawdown_curve: DrawdownPoint[];
  price_history: PricePoint[];
  trades: Trade[];
  trade_count: number;
};

const STRATEGY_LABELS: Record<Strategy, string> = {
  buy_and_hold: "Buy & Hold",
  sma_crossover: "SMA Crossover",
  rsi: "RSI",
};

export default function Home() {
  const [tickers, setTickers] = useState<string[]>([]);
  const [symbol, setSymbol] = useState("");
  const [strategy, setStrategy] = useState<Strategy>("buy_and_hold");
  const [shortWindow, setShortWindow] = useState(20);
  const [longWindow, setLongWindow] = useState(50);
  const [rsiWindow, setRsiWindow] = useState(14);
  const [oversold, setOversold] = useState(30);
  const [overbought, setOverbought] = useState(70);

  const [result, setResult] = useState<BacktestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showBuys, setShowBuys] = useState(true);
  const [showSells, setShowSells] = useState(true);

  // One row per trading day, with buy/sell prices folded in where a trade happened.
  // Keeping everything in a single array (instead of separate arrays per series)
  // is what lets the chart's tooltip and the zoom brush line up correctly.
  const priceWithTrades = useMemo(() => {
    if (!result) return [];
    const buyPriceByDate = new Map(result.trades.filter((t) => t.action === "BUY").map((t) => [t.date, t.price]));
    const sellPriceByDate = new Map(result.trades.filter((t) => t.action === "SELL").map((t) => [t.date, t.price]));
    return result.price_history.map((p) => ({
      date: p.date,
      close: p.close,
      buy: buyPriceByDate.get(p.date),
      sell: sellPriceByDate.get(p.date),
    }));
  }, [result]);

  useEffect(() => {
    fetch(`${API_URL}/api/tickers`)
      .then((res) => res.json())
      .then((data: string[]) => {
        setTickers(data);
        if (data.length > 0) setSymbol(data[0]);
      })
      .catch(() => setError("Could not reach the backend API."));
  }, []);

  async function runBacktest(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);

    try {
      const res = await fetch(`${API_URL}/api/backtest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol,
          strategy,
          short_window: shortWindow,
          long_window: longWindow,
          rsi_window: rsiWindow,
          oversold,
          overbought,
        }),
      });

      if (!res.ok) {
        const body = await res.json();
        throw new Error(body.detail || "Backtest failed.");
      }

      setResult(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col flex-1 items-center bg-zinc-50 font-sans dark:bg-black">
      <main className="flex w-full max-w-3xl flex-col gap-8 py-16 px-6">
        <h1 className="text-2xl font-semibold text-black dark:text-zinc-50">
          LedgerBT - Strategy Backtester
        </h1>

        <form onSubmit={runBacktest} className="flex flex-col gap-4 rounded-lg border border-black/[.08] p-6 dark:border-white/[.145]">
          <div className="flex gap-4">
            <label className="flex flex-1 flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
              Ticker
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="rounded border border-black/[.08] bg-white px-2 py-1.5 dark:border-white/[.145] dark:bg-zinc-900"
              >
                {tickers.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-1 flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
              Strategy
              <select
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as Strategy)}
                className="rounded border border-black/[.08] bg-white px-2 py-1.5 dark:border-white/[.145] dark:bg-zinc-900"
              >
                {Object.entries(STRATEGY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {strategy === "sma_crossover" && (
            <div className="flex gap-4">
              <label className="flex flex-1 flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
                Short window (days)
                <input
                  type="number"
                  value={shortWindow}
                  onChange={(e) => setShortWindow(Number(e.target.value))}
                  className="rounded border border-black/[.08] bg-white px-2 py-1.5 dark:border-white/[.145] dark:bg-zinc-900"
                />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
                Long window (days)
                <input
                  type="number"
                  value={longWindow}
                  onChange={(e) => setLongWindow(Number(e.target.value))}
                  className="rounded border border-black/[.08] bg-white px-2 py-1.5 dark:border-white/[.145] dark:bg-zinc-900"
                />
              </label>
            </div>
          )}

          {strategy === "rsi" && (
            <div className="flex gap-4">
              <label className="flex flex-1 flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
                RSI window (days)
                <input
                  type="number"
                  value={rsiWindow}
                  onChange={(e) => setRsiWindow(Number(e.target.value))}
                  className="rounded border border-black/[.08] bg-white px-2 py-1.5 dark:border-white/[.145] dark:bg-zinc-900"
                />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
                Oversold
                <input
                  type="number"
                  value={oversold}
                  onChange={(e) => setOversold(Number(e.target.value))}
                  className="rounded border border-black/[.08] bg-white px-2 py-1.5 dark:border-white/[.145] dark:bg-zinc-900"
                />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
                Overbought
                <input
                  type="number"
                  value={overbought}
                  onChange={(e) => setOverbought(Number(e.target.value))}
                  className="rounded border border-black/[.08] bg-white px-2 py-1.5 dark:border-white/[.145] dark:bg-zinc-900"
                />
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !symbol}
            className="rounded bg-black px-4 py-2 text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {loading ? "Running..." : "Run Backtest"}
          </button>
        </form>

        {error && <p className="text-red-600 dark:text-red-400">{error}</p>}

        {result && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-5 gap-4 text-center">
              <Stat label="Starting Value" value={`$${result.starting_value.toLocaleString()}`} />
              <Stat label="Ending Value" value={`$${result.ending_value.toLocaleString()}`} />
              <Stat label="Total Return" value={`${result.total_return_pct.toFixed(2)}%`} />
              <Stat label="Max Drawdown" value={`${result.max_drawdown_pct.toFixed(2)}%`} />
              <Stat label="Trades" value={result.trade_count.toString()} />
            </div>

            <div>
              <h2 className="mb-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">Equity Curve</h2>
              <div className="h-80 w-full rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={result.equity_curve}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" tick={false} />
                    <YAxis scale="log" domain={["auto", "auto"]} tickFormatter={(v) => `$${Number(v).toLocaleString()}`} />
                    <Tooltip formatter={(v) => `$${Number(v).toLocaleString()}`} />
                    <Line type="monotone" dataKey="value" stroke="#2563eb" dot={false} />
                    <Brush dataKey="date" height={20} stroke="#2563eb" tickFormatter={() => ""} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div>
              <h2 className="mb-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">Drawdown</h2>
              <div className="h-48 w-full rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={result.drawdown_curve}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" tick={false} />
                    <YAxis tickFormatter={(v) => `${v}%`} />
                    <Tooltip formatter={(v) => `${Number(v).toFixed(2)}%`} />
                    <Area type="monotone" dataKey="drawdown_pct" stroke="#dc2626" fill="#fca5a5" />
                    <Brush dataKey="date" height={20} stroke="#dc2626" tickFormatter={() => ""} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Price &amp; Trades ({result.symbol})
                </h2>
                <div className="flex gap-4 text-xs text-zinc-600 dark:text-zinc-400">
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={showBuys} onChange={(e) => setShowBuys(e.target.checked)} />
                    Show buys
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={showSells} onChange={(e) => setShowSells(e.target.checked)} />
                    Show sells
                  </label>
                </div>
              </div>
              <div className="h-80 w-full rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={priceWithTrades}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" tick={false} />
                    <YAxis domain={["auto", "auto"]} tickFormatter={(v) => `$${v}`} />
                    <Tooltip content={<PriceTradeTooltip />} />
                    <Line dataKey="close" name="Price" stroke="#52525b" dot={false} />
                    {showBuys && <Scatter dataKey="buy" name="Buy" fill="#16a34a" shape="triangle" />}
                    {showSells && <Scatter dataKey="sell" name="Sell" fill="#dc2626" shape="triangle" />}
                    <Brush dataKey="date" height={20} stroke="#52525b" tickFormatter={() => ""} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Green triangles = buys, red triangles = sells. Drag the bar below the chart to zoom into a date range.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
      <div className="text-xs text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className="text-lg font-semibold text-black dark:text-zinc-50">{value}</div>
    </div>
  );
}

type TooltipEntry = { name?: string; value?: number; color?: string };

// Recharts' default Tooltip adds a redundant "date" entry for each Scatter series
// (its x-coordinate), alongside the y-value entries we actually want to show.
// This filters that out and formats only the real price/trade values.
function PriceTradeTooltip({ active, payload, label }: { active?: boolean; payload?: TooltipEntry[]; label?: string }) {
  if (!active || !payload || payload.length === 0) return null;
  const entries = payload.filter((p) => p.name !== "date" && p.value != null);
  if (entries.length === 0) return null;

  return (
    <div className="rounded border border-black/[.08] bg-white px-3 py-2 text-xs shadow dark:border-white/[.145] dark:bg-zinc-900">
      <div className="mb-1 font-medium text-zinc-900 dark:text-zinc-100">{label}</div>
      {entries.map((entry) => (
        <div key={entry.name} style={{ color: entry.color }}>
          {entry.name}: ${Number(entry.value).toFixed(2)}
        </div>
      ))}
    </div>
  );
}
