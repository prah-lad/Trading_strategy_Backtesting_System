"use client";

import { useEffect, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

type Strategy = "buy_and_hold" | "sma_crossover" | "rsi";

type EquityPoint = { date: string; value: number };

type BacktestResult = {
  symbol: string;
  strategy: string;
  starting_value: number;
  ending_value: number;
  total_return_pct: number;
  equity_curve: EquityPoint[];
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
          LedgerBT — Strategy Backtester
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
            <div className="grid grid-cols-4 gap-4 text-center">
              <Stat label="Starting Value" value={`$${result.starting_value.toLocaleString()}`} />
              <Stat label="Ending Value" value={`$${result.ending_value.toLocaleString()}`} />
              <Stat label="Total Return" value={`${result.total_return_pct.toFixed(2)}%`} />
              <Stat label="Trades" value={result.trade_count.toString()} />
            </div>

            <div className="h-80 w-full rounded-lg border border-black/[.08] p-4 dark:border-white/[.145]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={result.equity_curve}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" tick={false} />
                  <YAxis scale="log" domain={["auto", "auto"]} tickFormatter={(v) => `$${Number(v).toLocaleString()}`} />
                  <Tooltip formatter={(v) => `$${Number(v).toLocaleString()}`} />
                  <Line type="monotone" dataKey="value" stroke="#2563eb" dot={false} />
                </LineChart>
              </ResponsiveContainer>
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
