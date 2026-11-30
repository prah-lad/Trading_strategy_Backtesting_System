"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Play, X } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  ALL_STRATEGIES,
  STRATEGY_LABELS,
  STRATEGY_COLORS,
  api,
  currency,
  defaults,
  percent,
  type BacktestResult,
  type SingleRun,
  type Strategy,
  type TickerInfo,
} from "./ledger";
import styles from "./stock-comparison.module.css";

type StockRow = Pick<
  BacktestResult,
  | "symbol"
  | "ending_value"
  | "starting_value"
  | "total_return_pct"
  | "max_drawdown_pct"
  | "sharpe_ratio"
  | "trade_count"
> & { trading_days: number; history: { date: string; value: number; drawdown_pct: number }[] };
type Result = { start_date: string; end_date: string; strategy: Strategy; stocks: StockRow[] };
type Parameter = Exclude<
  keyof SingleRun,
  "symbol" | "start_date" | "end_date" | "starting_cash" | "strategy"
>;
type Setting = [key: Parameter, label: string, initial: number, min: number, max?: number];

const settings: Record<Strategy, Setting[]> = {
  buy_and_hold: [],
  sma_crossover: [
    ["short_window", "Short window", 20, 1],
    ["long_window", "Long window", 50, 2],
  ],
  rsi: [
    ["rsi_window", "RSI window", 14, 1],
    ["oversold", "Oversold", 30, 0, 100],
    ["overbought", "Overbought", 70, 0, 100],
  ],
  macd: [
    ["macd_fast", "Fast EMA", 12, 1],
    ["macd_slow", "Slow EMA", 26, 2],
    ["macd_signal", "Signal EMA", 9, 1],
  ],
  bollinger_bands: [
    ["bb_window", "Band window", 20, 2],
    ["bb_std", "Standard deviations", 2, 1],
  ],
  monthly_sma: [["monthly_sma_window", "Window (months)", 10, 2]],
};

// Runs the SAME strategy on several tickers at once so you can see whether
// a result that worked on one stock holds up on others, or was just luck.
export function StockComparison({ tickers, active }: { tickers: TickerInfo[]; active: boolean }) {
  const [symbols, setSymbols] = useState(() =>
    Array.from(
      new Set([
        ...["AAPL", "MSFT"].filter((s) => tickers.some((t) => t.symbol === s)),
        ...tickers.map((t) => t.symbol),
      ]),
    ).slice(0, 2),
  );
  const [strategy, setStrategy] = useState<Strategy>("buy_and_hold");
  const [start, setStart] = useState(defaults.start_date || "");
  const [end, setEnd] = useState(defaults.end_date || "");
  const [cash, setCash] = useState(String(defaults.starting_cash));
  const [params, setParams] = useState<Partial<Record<Parameter, string>>>({});
  const [loading, setLoading] = useState(false);
  const [completed, setCompleted] = useState<{ key: string; result: Result } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);

  const request = {
    symbols,
    strategy,
    start_date: start || null,
    end_date: end || null,
    starting_cash: Number(cash),
    ...Object.fromEntries(
      settings[strategy].map(([key, , initial]) => [key, Number(params[key] ?? initial)]),
    ),
  };
  const requestKey = JSON.stringify(request);
  const invalidPeriod = Boolean(start && end && start >= end);
  const available = tickers.filter((t) => !symbols.includes(t.symbol));
  const error = failure?.key === requestKey ? failure.message : null;
  const result = completed?.key === requestKey && !error ? completed.result : null;

  async function run(e: FormEvent) {
    e.preventDefault();
    if (loading || symbols.length < 2 || invalidPeriod) return;
    setLoading(true);
    setFailure(null);
    try {
      const result = await api<Result>("compare-stocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestKey,
      });
      setCompleted({ key: requestKey, result });
    } catch (e) {
      setFailure({ key: requestKey, message: e instanceof Error ? e.message : "Could not compare stocks." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="dashboard">
      <form className={styles.form} aria-label="Stock comparison settings" onSubmit={run}>
        <div className={styles.fields}>
          <label>
            Strategy
            <select
              className="field-input"
              aria-label="Strategy"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as Strategy)}
            >
              {ALL_STRATEGIES.map((s) => (
                <option key={s} value={s}>
                  {STRATEGY_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Start date
            <input
              type="date"
              className="field-input"
              value={start}
              max={end || undefined}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            End date
            <input
              type="date"
              className="field-input"
              value={end}
              min={start || undefined}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <label>
            Capital per stock ($)
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              className="field-input"
              value={cash}
              onChange={(e) => setCash(e.target.value)}
            />
          </label>
          <button className="run-button" disabled={loading || symbols.length < 2 || invalidPeriod}>
            <Play size={14} fill="currentColor" />
            {loading ? "Comparing…" : "Run Comparison"}
          </button>
        </div>
        {settings[strategy].length > 0 && (
          <div className={styles.parameters}>
            {settings[strategy].map(([key, label, initial, min, max]) => (
              <label key={key}>
                {label}
                <input
                  className="field-input"
                  type="number"
                  required
                  min={min}
                  max={max}
                  step="1"
                  value={params[key] ?? initial}
                  onChange={(e) => setParams({ ...params, [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
        )}
        <div className={styles.stocks} role="group" aria-label="Selected stocks">
          {symbols.map((symbol) => (
            <button
              type="button"
              key={symbol}
              aria-label={`Remove ${symbol}`}
              onClick={() => setSymbols(symbols.filter((s) => s !== symbol))}
            >
              {symbol}
              <X size={13} />
            </button>
          ))}
          <select
            aria-label="Add stock"
            className="field-input"
            value=""
            disabled={!available.length}
            onChange={(e) => setSymbols([...symbols, e.target.value])}
          >
            <option value="" disabled>
              Add stock…
            </option>
            {available.map((t) => (
              <option key={t.symbol} value={t.symbol}>
                {t.symbol} – {t.name}
              </option>
            ))}
          </select>
        </div>
      </form>
      {invalidPeriod && (
        <p className="notice error" role="alert">
          End date must be after start date.
        </p>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {result ? (
        <>
          <StockRanking result={result} tickers={tickers} />
          {active && <StockCharts result={result} />}
        </>
      ) : (
        !invalidPeriod &&
        !error && (
          <p className="empty-state" role="status">
            {loading
              ? "Comparing stock returns…"
              : symbols.length < 2
                ? "Select at least two stocks to compare."
                : "Run the comparison to rank the selected stocks by total return."}
          </p>
        )
      )}
    </div>
  );
}

// The table ranking every selected stock by total return, best first.
function StockRanking({ result, tickers }: { result: Result; tickers: TickerInfo[] }) {
  const { stocks } = result;
  const best = stocks[0].total_return_pct;
  const leaders = stocks
    .filter((r) => r.total_return_pct === best)
    .map((r) => r.symbol)
    .join(", ");
  const names = new Map(tickers.map((t) => [t.symbol, t.name]));
  return (
    <section className="panel">
      <header className="panel-title">
        <h2>Stock returns</h2>
      </header>
      <div className={styles.summary}>
        <p>
          Highest return <strong>{leaders}</strong>{" "}
          <span className={best > 0 ? "gain" : best < 0 ? "loss" : ""}>{percent(best)}</span>
        </p>
        <p>
          {STRATEGY_LABELS[result.strategy]} · {result.start_date} – {result.end_date} ·{" "}
          {currency(stocks[0].starting_value)} per stock
        </p>
      </div>
      <div className="table-scroll">
        <table className="performance" aria-label="Stocks ranked by total return">
          <thead>
            <tr>
              {[
                "Stock",
                "Total return",
                "Ending value",
                "Max drawdown",
                "Sharpe",
                "Trades",
                "Trading days",
              ].map((label) => (
                <th scope="col" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stocks.map((r) => (
              <tr key={r.symbol}>
                <th scope="row">
                  <strong>{r.symbol}</strong>
                  <span className={styles.company}>{names.get(r.symbol)}</span>
                </th>
                <td className={r.total_return_pct > 0 ? "gain" : r.total_return_pct < 0 ? "loss" : ""}>
                  {percent(r.total_return_pct)}
                </td>
                <td>{currency(r.ending_value)}</td>
                <td className={r.max_drawdown_pct < 0 ? "loss" : ""}>{r.max_drawdown_pct.toFixed(2)}%</td>
                <td>{r.sharpe_ratio.toFixed(2)}</td>
                <td>{r.trade_count}</td>
                <td>{r.trading_days.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const fullDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const shortMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

// One small chart per stock, all on the same scale, so an equally big move
// looks equally big no matter which stock it happened on.
function StockCharts({ result }: { result: Result }) {
  const [metric, setMetric] = useState<"value" | "drawdown_pct">("value");
  const drawdown = metric === "drawdown_pct";
  const label = drawdown ? "Drawdown" : "Portfolio value";

  const series = useMemo(
    () =>
      result.stocks.map((stock) => ({
        stock,
        points: stock.history.map((point) => ({ ...point, time: Date.parse(point.date) })),
      })),
    [result.stocks],
  );

  // Every panel uses the same bounds so equally large moves look equally large.
  const domain = useMemo<[number, number]>(() => {
    let low = Infinity,
      high = -Infinity;
    for (const { points } of series) {
      for (const point of points) {
        low = Math.min(low, point[metric]);
        high = Math.max(high, point[metric]);
      }
    }
    if (low === high) {
      if (drawdown) return [-1, 0];
      const pad = Math.max(0.01, high * 0.01);
      return [Math.max(0, low - pad), high + pad];
    }
    return [low, high];
  }, [series, metric, drawdown]);

  const first = Date.parse(result.start_date);
  const last = Date.parse(result.end_date);
  const dateTick = new Intl.DateTimeFormat("en-US", {
    month: "short",
    ...(last - first > 180 * 86400000 ? { year: "2-digit" } : { day: "numeric" }),
    timeZone: "UTC",
  });

  return (
    <section aria-label="Stock charts">
      <header className={styles.chartHeader}>
        <h2>Stock charts</h2>
        <div className="segments" role="group" aria-label="Chart metric">
          <button type="button" aria-pressed={!drawdown} onClick={() => setMetric("value")}>
            Portfolio value
          </button>
          <button type="button" aria-pressed={drawdown} onClick={() => setMetric("drawdown_pct")}>
            Drawdown
          </button>
        </div>
      </header>
      <div className="analytics-grid">
        {series.map(({ stock, points }) => (
          <section key={stock.symbol} className="panel" aria-label={stock.symbol + " " + label}>
            <header className="panel-title">
              <h3>{stock.symbol}</h3>
              <small className={styles.chartStat}>
                {drawdown
                  ? "Max drawdown " + percent(stock.max_drawdown_pct)
                  : "Ending value " + currency(stock.ending_value)}
              </small>
            </header>
            <div className="plot small-plot">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ top: 9, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--grid)" />
                  <XAxis
                    type="number"
                    scale="utc"
                    dataKey="time"
                    domain={[first, last]}
                    tickCount={5}
                    minTickGap={20}
                    tickFormatter={(time) => dateTick.format(time)}
                    tickLine={false}
                    tickMargin={8}
                  />
                  <YAxis
                    domain={domain}
                    tickCount={5}
                    width={62}
                    tickLine={false}
                    tickFormatter={(n) => (drawdown ? n + "%" : shortMoney.format(n))}
                  />
                  <Tooltip
                    labelFormatter={(time) => fullDate.format(Number(time))}
                    formatter={(v) => (drawdown ? percent(Number(v)) : currency(Number(v)))}
                  />
                  <Line
                    dataKey={metric}
                    name={label}
                    stroke={STRATEGY_COLORS[result.strategy]}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 3 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
