"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BarChart3,
  ChartNoAxesCombined,
  BookOpen,
  Bookmark,
  BookmarkPlus,
  ExternalLink,
  Menu,
  FlaskConical,
  BookOpenText,
  type LucideIcon,
  ListOrdered,
  Moon,
  PieChart,
  Sun,
} from "lucide-react";

import { Analytics, ComparisonResults } from "./comparison";
import { ComparisonControls } from "./comparison-controls";
import { StockComparison } from "./stock-comparison";
import { RunLibrary } from "./run-library";
import {
  ALL_STRATEGIES,
  STRATEGY_LABELS,
  STRATEGY_COLORS,
  defaults,
  api,
  post,
  type BacktestResult,
  type TickerInfo,
  type Strategy,
  type Comparison,
  type SingleRun,
  type SavedRun,
} from "./ledger";

type Page = "backtest" | "compare" | "stocks" | "history" | "analytics" | "saved" | "docs";
type Theme = "light" | "dark";
const COLOR_PRICE_LINE = "var(--series-blue)";
const COLOR_BUY = "var(--gain)";
const COLOR_SELL = "var(--loss)";
const COLOR_DRAWDOWN = "var(--loss)";
const cardClass = "surface";
const inputClass = "field-input";
const dateLabel = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

// Checks if the form's current settings are the ones the last comparison
// actually ran with -- used so stale results don't show while you're still
// editing the ticker/dates/strategies for a new run.
function sameSettings(a: Comparison | null, b: Comparison) {
  return (
    a !== null &&
    a.symbol === b.symbol &&
    a.start_date === b.start_date &&
    a.end_date === b.end_date &&
    a.starting_cash === b.starting_cash &&
    a.strategies.length === b.strategies.length &&
    a.strategies.every((s) => b.strategies.includes(s))
  );
}

const NAV_ITEMS: { key: Page; label: string; icon: LucideIcon }[] = [
  { key: "backtest", label: "Backtest", icon: FlaskConical },
  { key: "compare", label: "Compare Strategies", icon: BarChart3 },
  { key: "history", label: "Trade History", icon: ListOrdered },
  { key: "analytics", label: "Analytics", icon: PieChart },
  { key: "stocks", label: "Compare Stocks", icon: ChartNoAxesCombined },
  { key: "saved", label: "Saved Backtests", icon: Bookmark },
  { key: "docs", label: "Documentation", icon: BookOpen },
];

type ChartMouseEvent = { activeLabel?: string | number } | undefined;

export default function Home() {
  const [theme, setTheme] = useState<Theme>("dark");
  const [page, setPage] = useState<Page>("compare");

  const [tickers, setTickers] = useState<TickerInfo[]>([]);
  const [symbol, setSymbol] = useState(defaults.symbol);
  const [startDate, setStartDate] = useState(defaults.start_date || "");
  const [endDate, setEndDate] = useState(defaults.end_date || "");
  const [startingCash, setStartingCash] = useState(10000);

  // --- Backtest page state ---
  const [strategy, setStrategy] = useState<Strategy>("buy_and_hold");
  const [shortWindow, setShortWindow] = useState(20);
  const [longWindow, setLongWindow] = useState(50);
  const [rsiWindow, setRsiWindow] = useState(14);
  const [oversold, setOversold] = useState(30);
  const [overbought, setOverbought] = useState(70);
  const [macdFast, setMacdFast] = useState(12);
  const [macdSlow, setMacdSlow] = useState(26);
  const [macdSignal, setMacdSignal] = useState(9);
  const [bbWindow, setBbWindow] = useState(20);
  const [bbStd, setBbStd] = useState(2);
  const [monthlySmaWindow, setMonthlySmaWindow] = useState(10);

  const [result, setResult] = useState<BacktestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [savingBacktest, setSavingBacktest] = useState(false);
  const [backtestSaveMessage, setBacktestSaveMessage] = useState("");
  const [showBuys, setShowBuys] = useState(true);
  const [showSells, setShowSells] = useState(true);

  const zoomDragStart = useRef<string | null>(null);
  const [zoomRefLeft, setZoomRefLeft] = useState<string | null>(null);
  const [zoomRefRight, setZoomRefRight] = useState<string | null>(null);
  const [zoomRange, setZoomRange] = useState<{ start: string; end: string } | null>(null);

  const [compareResults, setCompareResults] = useState<BacktestResult[] | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [single, setSingle] = useState<SingleRun | null>(null);
  const [compareLoading, setCompareLoading] = useState(true);
  const [compareError, setCompareError] = useState<{ settings: Comparison; message: string } | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [selectedStrategies, setSelectedStrategies] = useState<Strategy[]>(ALL_STRATEGIES);
  const [menu, setMenu] = useState(false);
  const [historyKey, setHistoryKey] = useState("single");
  const gridColor = "var(--grid)";
  // One row per trading day, with buy/sell prices folded in where a trade happened.
  // Keeping everything in a single array (instead of separate arrays per series)
  // is what lets the chart's tooltip and the zoom selection line up correctly.
  const priceWithTrades = useMemo(() => {
    if (!result) return [];
    const buyPriceByDate = new Map(
      result.trades.filter((t) => t.action === "BUY").map((t) => [t.date, t.price]),
    );
    const sellPriceByDate = new Map(
      result.trades.filter((t) => t.action === "SELL").map((t) => [t.date, t.price]),
    );
    return result.price_history.map((p) => ({
      ...p,
      buy: buyPriceByDate.get(p.date),
      sell: sellPriceByDate.get(p.date),
    }));
  }, [result]);

  const zoomedEquityCurve = useMemo(() => {
    if (!result) return [];
    if (!zoomRange) return result.equity_curve;
    return result.equity_curve.filter((p) => p.date >= zoomRange.start && p.date <= zoomRange.end);
  }, [result, zoomRange]);

  const zoomedDrawdownCurve = useMemo(() => {
    if (!result) return [];
    if (!zoomRange) return result.drawdown_curve;
    return result.drawdown_curve.filter((p) => p.date >= zoomRange.start && p.date <= zoomRange.end);
  }, [result, zoomRange]);

  const zoomedPriceWithTrades = useMemo(() => {
    if (!zoomRange) return priceWithTrades;
    return priceWithTrades.filter((p) => p.date >= zoomRange.start && p.date <= zoomRange.end);
  }, [priceWithTrades, zoomRange]);

  function onZoomMouseDown(e: ChartMouseEvent) {
    if (e?.activeLabel) {
      zoomDragStart.current = String(e.activeLabel);
      setZoomRefLeft(String(e.activeLabel));
    }
  }
  function onZoomMouseMove(e: ChartMouseEvent) {
    if (zoomDragStart.current && e?.activeLabel) setZoomRefRight(String(e.activeLabel));
  }
  function onZoomMouseUp(e: ChartMouseEvent) {
    const left = zoomDragStart.current;
    const right = e?.activeLabel != null ? String(e.activeLabel) : null;
    if (left && right && left !== right) {
      const [start, end] = left < right ? [left, right] : [right, left];
      setZoomRange({ start, end });
    }
    zoomDragStart.current = null;
    setZoomRefLeft(null);
    setZoomRefRight(null);
  }
  function onZoomDoubleClick(e: ChartMouseEvent) {
    if (e?.activeLabel == null) return;
    const clickedDate = String(e.activeLabel);
    const visible = zoomedEquityCurve;
    const idx = visible.findIndex((p) => p.date === clickedDate);
    if (idx === -1) return;
    const half = Math.max(7, Math.floor(visible.length / 4));
    const startIdx = Math.max(0, idx - half);
    const endIdx = Math.min(visible.length - 1, idx + half);
    if (endIdx <= startIdx) return;
    setZoomRange({ start: visible[startIdx].date, end: visible[endIdx].date });
  }

  useEffect(() => {
    const controller = new AbortController();
    async function initialize() {
      setCatalogError("");
      setCompareError(null);
      setCompareLoading(true);
      let list: TickerInfo[];
      try {
        list = await api<TickerInfo[]>("tickers", { signal: controller.signal });
        if (!list.length) throw new Error("No tickers have been imported into the price database.");
        setTickers(list);
      } catch (e) {
        if (!controller.signal.aborted) {
          setCatalogError(errorText(e));
          setCompareLoading(false);
        }
        return;
      }
      const config = {
        ...defaults,
        symbol: list.some((t) => t.symbol === defaults.symbol) ? defaults.symbol : list[0].symbol,
      };
      setSymbol(config.symbol);
      try {
        const data = await post<BacktestResult[]>("compare", config, controller.signal);
        if (!controller.signal.aborted) {
          setCompareResults(data);
          setComparison(config);
        }
      } catch (e) {
        if (!controller.signal.aborted) setCompareError({ settings: config, message: errorText(e) });
      } finally {
        if (!controller.signal.aborted) setCompareLoading(false);
      }
    }
    void initialize();
    return () => controller.abort();
  }, [catalogAttempt]);

  function errorText(e: unknown) {
    return e instanceof Error ? e.message : "Request failed. Please try again.";
  }
  function navigate(next: Page) {
    setPage(next);
    setMenu(false);
    window.scrollTo(0, 0);
  }
  async function executeComparison(config: Comparison) {
    setCompareLoading(true);
    setCompareError(null);
    try {
      const data = await post<BacktestResult[]>("compare", config);
      setCompareResults(data);
      setComparison(config);
    } catch (e) {
      setCompareError({ settings: config, message: errorText(e) });
    } finally {
      setCompareLoading(false);
    }
  }
  async function executeSingle(config: SingleRun) {
    setLoading(true);
    setError("");
    setBacktestSaveMessage("");
    try {
      const data = await post<BacktestResult>("backtest", config);
      setResult(data);
      setSingle(config);
      setZoomRange(null);
      setHistoryKey("single");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }
  async function saveCurrentBacktest() {
    if (!single) return;
    setSavingBacktest(true);
    setBacktestSaveMessage("");
    try {
      await post("saved", single);
      setBacktestSaveMessage("Backtest saved.");
    } catch (e) {
      setBacktestSaveMessage(errorText(e));
    } finally {
      setSavingBacktest(false);
    }
  }
  const common = {
    symbol,
    start_date: startDate || null,
    end_date: endDate || null,
    starting_cash: startingCash,
  };
  function runBacktest(e: React.FormEvent) {
    e.preventDefault();
    void executeSingle({
      ...common,
      strategy,
      short_window: shortWindow,
      long_window: longWindow,
      rsi_window: rsiWindow,
      oversold,
      overbought,
      macd_fast: macdFast,
      macd_slow: macdSlow,
      macd_signal: macdSignal,
      bb_window: bbWindow,
      bb_std: bbStd,
      monthly_sma_window: monthlySmaWindow,
    });
  }
  async function openSaved(entry: SavedRun) {
    const c = entry.parameters;
    setSymbol(c.symbol);
    setStartDate(c.start_date || "");
    setEndDate(c.end_date || "");
    setStartingCash(c.starting_cash);
    navigate(entry.kind);
    if (entry.kind === "compare") {
      setSelectedStrategies(entry.parameters.strategies);
      await executeComparison(entry.parameters);
    } else {
      const r = entry.parameters;
      setStrategy(r.strategy);
      setShortWindow(r.short_window);
      setLongWindow(r.long_window);
      setRsiWindow(r.rsi_window);
      setOversold(r.oversold);
      setOverbought(r.overbought);
      setMacdFast(r.macd_fast);
      setMacdSlow(r.macd_slow);
      setMacdSignal(r.macd_signal);
      setBbWindow(r.bb_window);
      setBbStd(r.bb_std);
      setMonthlySmaWindow(r.monthly_sma_window);
      await executeSingle(r);
    }
  }
  const pageMeta: Record<Page, { title: string; subtitle: string }> = {
    backtest: { title: "Backtest", subtitle: "Run a single strategy against historical price data." },
    compare: {
      title: "Compare Strategies",
      subtitle: "Backtest and compare multiple trading strategies on the same historical data.",
    },
    stocks: { title: "Compare Stocks", subtitle: "Rank stocks by return using one strategy, equal starting capital, and a shared trading period." },
    history: { title: "Trade History", subtitle: "Inspect the trades behind each strategy result." },
    analytics: {
      title: "Analytics",
      subtitle: "Compare individual equity curves from your latest comparison.",
    },
    saved: { title: "Saved Backtests", subtitle: "Save settings and rerun a historical backtest." },
    docs: { title: "Documentation", subtitle: "How LedgerBT's engine and strategies work." },
  };

  const history = [
    ...(result ? [{ key: "single", run: result }] : []),
    ...(compareResults || []).map((run) => ({ key: run.strategy, run })),
  ];
  const activeHistory = history.find((h) => h.key === historyKey) || history[0];
  const draft = { ...common, strategies: selectedStrategies };
  const matchesRun = sameSettings(comparison, draft);
  const runError = compareError && sameSettings(compareError.settings, draft) ? compareError.message : "";
  const displayed = matchesRun && !runError && compareResults?.length ? compareResults : null;
  const curve = displayed?.[0].equity_curve;
  const from = startDate || curve?.[0]?.date;
  const to = endDate || curve?.at(-1)?.date;
  const status = compareLoading
    ? "Running comparison"
    : catalogError || runError
      ? "Run unavailable"
      : displayed
        ? "Run complete"
        : matchesRun
          ? "No results"
          : "Awaiting run";
  return (
    <div className={`workspace ${theme === "dark" ? "dark" : ""}`}>
      {menu && <button className="scrim" aria-label="Close navigation" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <div className="brand">
          <BookOpenText size={21} strokeWidth={1.6} aria-hidden="true" />
          <span>
            Ledger<b>BT</b>
          </span>
        </div>
        <nav aria-label="Main navigation">
          {["Workspace", "Resources"].map((group) => (
            <div className="nav-group" key={group}>
              <h2>{group}</h2>
              {NAV_ITEMS.filter(
                (item) => (item.key === "saved" || item.key === "docs") === (group === "Resources"),
              ).map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  title={label}
                  aria-label={label}
                  aria-current={key === page ? "page" : undefined}
                  onClick={() => navigate(key)}
                >
                  <Icon size={16} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <a
          className="repo"
          aria-label="View on GitHub"
          title="View on GitHub"
          href="https://github.com/prah-lad/Trading_strategy_Backtesting_System"
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={15} />
          <span>View on GitHub</span>
        </a>
      </aside>
      <div className="content">
        <header className="masthead">
          <button
            className="menu-button"
            aria-label="Open navigation"
            aria-expanded={menu}
            onClick={() => setMenu(true)}
          >
            <Menu />
          </button>
          <div className="page-heading">
            <h1>{pageMeta[page].title}</h1>
            {page === "compare" ? (
              <p className="run-context">
                <b>{symbol}</b>
                <span>
                  {from ? dateLabel.format(new Date(from)) : "First trading day"} –{" "}
                  {to ? dateLabel.format(new Date(to)) : "Last trading day"}
                </span>
                <span>
                  {selectedStrategies.length} {selectedStrategies.length === 1 ? "strategy" : "strategies"}
                </span>
              </p>
            ) : (
              <p>{pageMeta[page].subtitle}</p>
            )}
          </div>
          {page === "compare" && (
            <div className="run-status" data-complete={status === "Run complete"} role="status">
              <i />
              {status}
            </div>
          )}
          <button
            className="theme-button"
            aria-label="Toggle theme"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <Moon size={17} /> : <Sun size={17} />}
          </button>
        </header>
        <main>
          {catalogError && (
            <div className="notice" role="alert">
              {catalogError}{" "}
              <button className="quiet" onClick={() => setCatalogAttempt((x) => x + 1)}>
                Retry
              </button>
            </div>
          )}
          {/* Backtest page: one strategy, one ticker, full charts (equity curve,
              drawdown, price with buy/sell markers), with drag/double-click zoom. */}
          {page === "backtest" && (
            <div className="flex flex-col gap-6">
              <form onSubmit={runBacktest} className={`flex flex-col gap-4 p-6 ${cardClass}`}>
                <div className="flex flex-wrap gap-4">
                  <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                    Ticker
                    <select
                      aria-label="Ticker"
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value)}
                      className={inputClass}
                    >
                      {tickers.map((t) => (
                        <option key={t.symbol} value={t.symbol}>
                          {t.symbol} – {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                    Strategy
                    <select
                      aria-label="Strategy"
                      value={strategy}
                      onChange={(e) => setStrategy(e.target.value as Strategy)}
                      className={inputClass}
                    >
                      {ALL_STRATEGIES.map((s) => (
                        <option key={s} value={s}>
                          {STRATEGY_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm text-[var(--ink)]">
                    Start date
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-sm text-[var(--ink)]">
                    End date
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className={inputClass}
                    />
                  </label>
                  <label className="flex w-36 flex-col gap-1 text-sm text-[var(--ink)]">
                    Initial Capital
                    <input
                      type="number"
                      required
                      min="0.01"
                      step="0.01"
                      value={startingCash}
                      onChange={(e) => setStartingCash(Number(e.target.value))}
                      className={inputClass}
                    />
                  </label>
                </div>

                {strategy === "sma_crossover" && (
                  <div className="flex gap-4">
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Short window (days)
                      <input
                        required
                        type="number"
                        value={shortWindow}
                        onChange={(e) => setShortWindow(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Long window (days)
                      <input
                        required
                        type="number"
                        value={longWindow}
                        onChange={(e) => setLongWindow(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                  </div>
                )}

                {strategy === "rsi" && (
                  <div className="flex gap-4">
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      RSI window (days)
                      <input
                        required
                        type="number"
                        value={rsiWindow}
                        onChange={(e) => setRsiWindow(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Oversold
                      <input
                        required
                        type="number"
                        value={oversold}
                        onChange={(e) => setOversold(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Overbought
                      <input
                        required
                        type="number"
                        value={overbought}
                        onChange={(e) => setOverbought(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                  </div>
                )}

                {strategy === "macd" && (
                  <div className="flex gap-4">
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Fast EMA (days)
                      <input
                        required
                        type="number"
                        value={macdFast}
                        onChange={(e) => setMacdFast(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Slow EMA (days)
                      <input
                        required
                        type="number"
                        value={macdSlow}
                        onChange={(e) => setMacdSlow(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Signal EMA (days)
                      <input
                        required
                        type="number"
                        value={macdSignal}
                        onChange={(e) => setMacdSignal(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                  </div>
                )}

                {strategy === "bollinger_bands" && (
                  <div className="flex gap-4">
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Window (days)
                      <input
                        required
                        type="number"
                        value={bbWindow}
                        onChange={(e) => setBbWindow(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Std. deviations
                      <input
                        required
                        type="number"
                        value={bbStd}
                        onChange={(e) => setBbStd(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                  </div>
                )}


                {strategy === "monthly_sma" && (
                  <div className="flex gap-4">
                    <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--ink)]">
                      Monthly SMA window (months)
                      <input
                        required
                        type="number"
                        min={2}
                        value={monthlySmaWindow}
                        onChange={(e) => setMonthlySmaWindow(Number(e.target.value))}
                        className={inputClass}
                      />
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !symbol || !tickers.length}
                  className="run-button self-start"
                >
                  {loading ? "Running..." : "Run Backtest"}
                </button>
              </form>

              {error && <p className="loss">{error}</p>}

              {result && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[var(--ink)]">
                      {result.symbol} -- {result.strategy_label}
                    </h2>
                    <div className="flex items-center gap-3">
                      {backtestSaveMessage && <span className="notice">{backtestSaveMessage}</span>}
                      <button
                        type="button"
                        className="run-button"
                        disabled={savingBacktest}
                        onClick={() => void saveCurrentBacktest()}
                      >
                        <BookmarkPlus size={15} />
                        {savingBacktest ? "Saving..." : "Save this backtest"}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4 lg:grid-cols-7">
                    <Stat label="Starting Value" value={`$${result.starting_value.toLocaleString()}`} />
                    <Stat label="Ending Value" value={`$${result.ending_value.toLocaleString()}`} />
                    <Stat label="Total Return" value={`${result.total_return_pct.toFixed(2)}%`} />
                    <Stat label="CAGR" value={`${result.cagr_pct.toFixed(2)}%`} />
                    <Stat
                      label="Max Drawdown"
                      value={`${result.max_drawdown_pct.toFixed(2)}%`}
                      accent={COLOR_DRAWDOWN}
                    />
                    <Stat label="Sharpe" value={result.sharpe_ratio.toFixed(2)} />
                    <Stat
                      label="Win Rate"
                      value={result.win_rate_pct != null ? `${result.win_rate_pct.toFixed(2)}%` : "--"}
                    />
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[var(--ink)]">Equity Curve</h2>
                      {zoomRange && (
                        <button
                          type="button"
                          onClick={() => setZoomRange(null)}
                          className="text-xs font-medium"
                          style={{ color: "var(--link)" }}
                        >
                          Reset zoom
                        </button>
                      )}
                    </div>
                    <div className={`h-80 w-full cursor-crosshair select-none p-4 ${cardClass}`}>
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          throttledEvents={[]}
                          data={zoomedEquityCurve}
                          onMouseDown={onZoomMouseDown}
                          onMouseMove={onZoomMouseMove}
                          onMouseUp={onZoomMouseUp}
                          onDoubleClick={onZoomDoubleClick}
                        >
                          <CartesianGrid stroke={gridColor} vertical={false} />
                          <XAxis dataKey="date" tick={false} />
                          <YAxis
                            scale="log"
                            domain={["auto", "auto"]}
                            tickFormatter={(v) => `$${Number(v).toLocaleString()}`}
                          />
                          <Tooltip formatter={(v) => `$${Number(v).toLocaleString()}`} />
                          <Line
                            type="monotone"
                            dataKey="value"
                            name={result.strategy_label}
                            stroke={STRATEGY_COLORS[result.strategy]}
                            strokeWidth={2}
                            dot={false}
                          />
                          {zoomRefLeft && zoomRefRight && (
                            <ReferenceArea
                              x1={zoomRefLeft}
                              x2={zoomRefRight}
                              strokeOpacity={0.3}
                              fill={STRATEGY_COLORS[result.strategy]}
                              fillOpacity={0.15}
                            />
                          )}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="mt-1 text-xs text-[var(--soft)]">
                      Drag to zoom into a date range, or double-click a point to zoom in around it -- all
                      three charts stay in sync.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div>
                      <h2 className="mb-2 text-sm font-semibold text-[var(--ink)]">Drawdown</h2>
                      <div className={`h-64 w-full cursor-crosshair select-none p-4 ${cardClass}`}>
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart
                            throttledEvents={[]}
                            data={zoomedDrawdownCurve}
                            onMouseDown={onZoomMouseDown}
                            onMouseMove={onZoomMouseMove}
                            onMouseUp={onZoomMouseUp}
                            onDoubleClick={onZoomDoubleClick}
                          >
                            <CartesianGrid stroke={gridColor} vertical={false} />
                            <XAxis dataKey="date" tick={false} />
                            <YAxis tickFormatter={(v) => `${v}%`} />
                            <Tooltip formatter={(v) => `${Number(v).toFixed(2)}%`} />
                            <Line
                              type="monotone"
                              dataKey="drawdown_pct"
                              stroke={COLOR_DRAWDOWN}
                              strokeWidth={2}
                              dot={false}
                            />
                            {zoomRefLeft && zoomRefRight && (
                              <ReferenceArea
                                x1={zoomRefLeft}
                                x2={zoomRefRight}
                                strokeOpacity={0.3}
                                fill={COLOR_DRAWDOWN}
                                fillOpacity={0.15}
                              />
                            )}
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-[var(--ink)]">
                          Price &amp; Trades ({result.symbol})
                        </h2>
                        <div className="flex gap-3 text-xs text-[var(--soft)]">
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={showBuys}
                              onChange={(e) => setShowBuys(e.target.checked)}
                            />
                            Buys
                          </label>
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={showSells}
                              onChange={(e) => setShowSells(e.target.checked)}
                            />
                            Sells
                          </label>
                        </div>
                      </div>
                      <div className={`h-64 w-full cursor-crosshair select-none p-4 ${cardClass}`}>
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart
                            throttledEvents={[]}
                            data={zoomedPriceWithTrades}
                            onMouseDown={onZoomMouseDown}
                            onMouseMove={onZoomMouseMove}
                            onMouseUp={onZoomMouseUp}
                            onDoubleClick={onZoomDoubleClick}
                          >
                            <CartesianGrid stroke={gridColor} vertical={false} />
                            <XAxis dataKey="date" tick={false} />
                            <YAxis domain={["auto", "auto"]} tickFormatter={(v) => `$${v}`} />
                            <Tooltip content={<PriceTradeTooltip />} />
                            <Line
                              dataKey="close"
                              name="Price"
                              stroke={COLOR_PRICE_LINE}
                              strokeWidth={2}
                              dot={false}
                            />
                            {showBuys && (
                              <Scatter dataKey="buy" name="Buy" fill={COLOR_BUY} shape="triangle" />
                            )}
                            {showSells && (
                              <Scatter dataKey="sell" name="Sell" fill={COLOR_SELL} shape="triangle" />
                            )}
                            {zoomRefLeft && zoomRefRight && (
                              <ReferenceArea
                                x1={zoomRefLeft}
                                x2={zoomRefRight}
                                strokeOpacity={0.3}
                                fill={COLOR_PRICE_LINE}
                                fillOpacity={0.15}
                              />
                            )}
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                      <p className="mt-1 text-xs text-[var(--soft)]">
                        <span style={{ color: COLOR_BUY }}>Green</span> = buys,{" "}
                        <span style={{ color: COLOR_SELL }}>red</span> = sells.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Compare Strategies page: run every selected strategy on one ticker
              and rank them against each other (see comparison.tsx). */}
          {page === "compare" && (
            <div className="dashboard">
              <ComparisonControls
                draft={draft}
                tickers={tickers}
                loading={compareLoading}
                onSymbol={setSymbol}
                onStart={setStartDate}
                onEnd={setEndDate}
                onCapital={setStartingCash}
                onStrategies={setSelectedStrategies}
                onRun={() => void executeComparison(draft)}
              />
              {runError && (
                <p className="notice error" role="alert">
                  {runError}
                </p>
              )}
              {displayed ? (
                <ComparisonResults key={JSON.stringify(comparison)} runs={displayed} />
              ) : (
                !catalogError &&
                !runError && (
                  <p className="empty-state" role="status">
                    {compareLoading
                      ? "Calculating returns from historical prices…"
                      : !selectedStrategies.length
                        ? "Select at least one strategy to compare."
                        : matchesRun
                          ? "No strategy results were returned for this period."
                          : "Run the comparison to see results for the selected settings."}
                  </p>
                )
              )}
            </div>
          )}
          {/* Kept mounted (just hidden) instead of unmounted on every page
              switch, so it doesn't lose its own settings/results each time
              you navigate away and back. */}
          {tickers.length > 0 ? (
            <div hidden={page !== "stocks"}><StockComparison active={page === "stocks"} tickers={tickers}/></div>
          ) : page === "stocks" && !catalogError && <p className="notice" role="status">Loading stocks…</p>}
          {page === "analytics" &&
            (compareResults?.length ? (
              <Analytics runs={compareResults} />
            ) : (
              <p className="notice">Complete a comparison to see strategy analytics.</p>
            ))}
          {/* Trade History page: pick whether to look at the single backtest's
              trades or one of the strategies from the latest comparison. */}
          {page === "history" && (
            <>
              <label className="history-picker">
                Trade source
                <select
                  aria-label="Trade source"
                  value={activeHistory?.key || ""}
                  onChange={(e) => setHistoryKey(e.target.value)}
                >
                  {history.map(({ key, run }) => (
                    <option key={key} value={key}>
                      {key === "single" ? "Backtest" : "Comparison"} · {run.symbol} · {run.strategy_label}
                    </option>
                  ))}
                </select>
              </label>
              <TradeHistoryView result={activeHistory?.run || null} />
            </>
          )}
          {page === "saved" && (
            <RunLibrary
              running={loading || compareLoading}
              comparison={comparison}
              single={single}
              onOpen={openSaved}
            />
          )}
          {page === "docs" && <DocumentationView />}
        </main>
      </div>
    </div>
  );
}

function TradeHistoryView({ result }: { result: BacktestResult | null }) {
  if (!result) {
    return <p className="notice">Run a backtest to see its trades here.</p>;
  }
  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold text-[var(--ink)]">
        {result.symbol} -- {result.strategy_label} ({result.trade_count} trades)
      </h2>
      <div className={`max-h-[70vh] overflow-auto ${cardClass}`}>
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-[var(--surface)]">
            <tr className="border-b border-black/10 text-left text-zinc-500 dark:border-white/10 dark:text-zinc-400">
              <th className="p-3">Date</th>
              <th className="p-3">Action</th>
              <th className="p-3 text-right">Shares</th>
              <th className="p-3 text-right">Price</th>
            </tr>
          </thead>
          <tbody>
            {!result.trades.length && (
              <tr>
                <td className="notice" colSpan={4}>
                  This strategy placed no trades during the selected period.
                </td>
              </tr>
            )}
            {result.trades.map((t, i) => (
              <tr key={i} className="border-b border-black/10 last:border-0 dark:border-white/10">
                <td className="p-3">{t.date}</td>
                <td
                  className="p-3 font-medium"
                  style={{ color: t.action === "BUY" ? COLOR_BUY : COLOR_SELL }}
                >
                  {t.action}
                </td>
                <td className="p-3 text-right">{t.shares.toLocaleString()}</td>
                <td className="p-3 text-right">${t.price.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DocumentationView() {
  return (
    <div className={`flex flex-col gap-6 p-6 text-sm text-[var(--ink)] ${cardClass}`}>
      <section>
        <h2 className="mb-1 text-base font-semibold text-[var(--ink)]">What LedgerBT does</h2>
        <p>
          LedgerBT simulates running a trading strategy against a stock&apos;s real historical daily price
          data, day by day, and reports how a starting amount of cash would have grown (or shrunk) by the end
          of that history.
        </p>
      </section>
      <section>
        <h2 className="mb-1 text-base font-semibold text-[var(--ink)]">Look-ahead bias protection</h2>
        <p>
          A signal based on a closing price
          executes at the
          <em> next </em> day&apos;s open. This means the engine never trades on information it would not have
          actually had at that point in time.
        </p>
      </section>
      <section>
        <h2 className="mb-1 text-base font-semibold text-[var(--ink)]">Strategies</h2>
        <ul className="flex flex-col gap-2">
          <li>
            <strong style={{ color: STRATEGY_COLORS.buy_and_hold }}>Buy &amp; Hold</strong> -- buys on day one
            and never sells. Used as a baseline to judge the other strategies against.
          </li>
          <li>
            <strong style={{ color: STRATEGY_COLORS.sma_crossover }}>SMA Crossover</strong> -- buys when the
            short moving average crosses above the long one, sells on the reverse cross.
          </li>
          <li>
            <strong style={{ color: STRATEGY_COLORS.rsi }}>RSI</strong> -- buys when RSI recovers back above
            the oversold line, sells when it drops back below the overbought line.
          </li>
          <li>
            <strong style={{ color: STRATEGY_COLORS.macd }}>MACD</strong> -- buys when the MACD line crosses
            above its signal line, sells on the reverse cross.
          </li>
          <li>
            <strong style={{ color: STRATEGY_COLORS.bollinger_bands }}>Bollinger Bands</strong> -- buys when
            price recovers back above the lower band, sells when it drops back below the upper band.
          </li>
          <li>
            <strong style={{ color: STRATEGY_COLORS.monthly_sma }}>Monthly SMA</strong> -- evaluated once a
            month, at the close of its last trading day: buys if that month closed above the moving average
            of the last several completed monthly closes, sells if it closed below.
          </li>
        </ul>
      </section>
      <section>
        <h2 className="mb-1 text-base font-semibold text-[var(--ink)]">Metrics</h2>
        <ul className="flex flex-col gap-2">
          <li>
            <strong>Total Return</strong> -- percent change from starting value to ending value.
          </li>
          <li>
            <strong>CAGR</strong> -- the constant yearly growth rate that would produce the same result over
            the actual number of years tested.
          </li>
          <li>
            <strong>Max Drawdown</strong> -- the worst decline from any peak portfolio value to the lowest
            point after it, a measure of risk, not just profit.
          </li>
          <li>
            <strong>Sharpe Ratio</strong> -- average daily return divided by its volatility, annualized;
            rewards steady gains over a bumpy ride at the same total return.
          </li>
          <li>
            <strong>Win Rate</strong> -- percentage of completed buy/sell round trips that were profitable.
            Shown as &ldquo;--&rdquo; for strategies like Buy &amp; Hold that never complete a round trip.
          </li>
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className={`p-4 ${cardClass}`}>
      <div className="text-xs text-[var(--soft)]">{label}</div>
      <div className="text-lg font-semibold text-[var(--ink)]" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
    </div>
  );
}

type TooltipEntry = { name?: string; value?: number; color?: string };

// Recharts' default Tooltip adds a redundant "date" entry for each Scatter series
// (its x-coordinate), alongside the y-value entries we actually want to show.
// This filters that out and formats only the real price/trade values.
function PriceTradeTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const entries = payload.filter((p) => p.name !== "date" && p.value != null);
  if (entries.length === 0) return null;

  return (
    <div className="surface px-3 py-2 text-xs">
      <div className="mb-1 font-medium text-[var(--ink)]">{label}</div>
      {entries.map((entry) => (
        <div key={entry.name} style={{ color: entry.color }}>
          {entry.name}: ${Number(entry.value).toFixed(2)}
        </div>
      ))}
    </div>
  );
}
