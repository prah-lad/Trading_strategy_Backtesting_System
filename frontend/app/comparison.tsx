"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Info } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { currency, percent, STRATEGY_COLORS, type BacktestResult } from "./ledger";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const moneyTick = (value: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: value >= 100000 ? "compact" : "standard",
    maximumFractionDigits: 0,
  }).format(value);

function Panel({
  title,
  hint,
  controls,
  children,
}: {
  title: string;
  hint?: string;
  controls?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <header className="panel-title">
        <h2>{title}</h2>
        {hint && (
          <span className="hint" tabIndex={0} aria-label={hint}>
            <Info size={15} />
            <span role="tooltip">{hint}</span>
          </span>
        )}
        {controls && <div className="panel-controls">{controls}</div>}
      </header>
      {children}
    </section>
  );
}

// The 5 quick-glance cards at the top of a comparison: whichever strategy
// won on each metric, plus how long the test period actually covered.
function Highlights({ runs }: { runs: BacktestResult[] }) {
  const best = runs.reduce((a, b) => (a.total_return_pct >= b.total_return_pct ? a : b));
  const lowest = runs.reduce((a, b) => (a.max_drawdown_pct >= b.max_drawdown_pct ? a : b));
  const sharpe = runs.reduce((a, b) => (a.sharpe_ratio >= b.sharpe_ratio ? a : b));
  const win = runs
    .filter((r) => r.win_rate_pct !== null)
    .sort((a, b) => b.win_rate_pct! - a.win_rate_pct!)[0];
  const curve = runs[0].equity_curve;
  const days = (Date.parse(curve[curve.length - 1].date) - Date.parse(curve[0].date)) / 86400000;
  const metrics = [
    {
      name: "Best Return",
      value: percent(best.total_return_pct),
      note: best.strategy_label,
      tone: returnTone(best.total_return_pct),
    },
    {
      name: "Lowest Drawdown",
      value: percent(lowest.max_drawdown_pct),
      note: lowest.strategy_label,
    },
    {
      name: "Highest Sharpe",
      value: sharpe.sharpe_ratio.toFixed(2),
      note: sharpe.strategy_label,
    },
    {
      name: "Highest Win Rate",
      value: win ? win.win_rate_pct!.toFixed(2) + "%" : "—",
      note: win?.strategy_label || "No closed trades",
    },
    {
      name: "Test Period",
      value: days >= 365 ? (days / 365.25).toFixed(1) + " years" : days + " days",
      note: curve.length.toLocaleString() + " trading days",
    },
  ];
  return (
    <div className="metrics">
      {metrics.map(({ name, value, note, tone }) => (
        <article key={name} className="metric">
          <h3>{name}</h3>
          <strong className={tone}>{value}</strong>
          <small>{note}</small>
        </article>
      ))}
    </div>
  );
}

const columns = [
  ["strategy_label", "Strategy"],
  ["ending_value", "Ending value"],
  ["total_return_pct", "Total return"],
  ["cagr_pct", "CAGR"],
  ["max_drawdown_pct", "Max drawdown"],
  ["sharpe_ratio", "Sharpe"],
  ["win_rate_pct", "Win rate"],
  ["trade_count", "Trades"],
] as const;

type SortKey = (typeof columns)[number][0];

export function returnTone(value: number) {
  return value > 0 ? "gain" : value < 0 ? "loss" : undefined;
}

// The full sortable results table -- click a column header to sort by it.
function Performance({ runs }: { runs: BacktestResult[] }) {
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({
    key: "total_return_pct",
    ascending: false,
  });
  const rows = [...runs].sort((a, b) => {
    const left = a[sort.key],
      right = b[sort.key];
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    const order = typeof left === "string" ? left.localeCompare(String(right)) : left - Number(right);
    return sort.ascending ? order : -order;
  });
  return (
    <Panel title="Performance Comparison">
      <div className="table-scroll">
        <table className="performance">
          <thead>
            <tr>
              {columns.map(([key, label]) => {
                const active = key === sort.key;
                const Icon = active ? (sort.ascending ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th
                    key={key}
                    scope="col"
                    aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSort({ key, ascending: active ? !sort.ascending : key === "strategy_label" })
                      }
                    >
                      {label}
                      <Icon size={12} aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.strategy}>
                <th scope="row">
                  <i style={{ background: STRATEGY_COLORS[r.strategy] }} />
                  {r.strategy_label}
                </th>
                <td>{currency(r.ending_value)}</td>
                <td className={returnTone(r.total_return_pct)}>{percent(r.total_return_pct)}</td>
                <td className={returnTone(r.cagr_pct)}>{percent(r.cagr_pct)}</td>
                <td className={returnTone(r.max_drawdown_pct)}>{r.max_drawdown_pct.toFixed(2)}%</td>
                <td>{r.sharpe_ratio.toFixed(2)}</td>
                <td>{r.win_rate_pct === null ? "—" : r.win_rate_pct.toFixed(2) + "%"}</td>
                <td>{r.trade_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

// Lines up every strategy's equity (or drawdown) curve by date into one
// array so the chart can plot them all on the same x-axis.
function timeline(runs: BacktestResult[], drawdown: boolean) {
  return runs[0].equity_curve.map(({ date }, i) => {
    const point: Record<string, string | number> = { date };
    for (const r of runs)
      point[r.strategy] = drawdown ? r.drawdown_curve[i].drawdown_pct : r.equity_curve[i].value;
    return point;
  });
}

// The equity/drawdown line chart. Drag across it to zoom into a date
// range, double-click a point to zoom in around it, click a line in the
// legend to hide/show that strategy.
function TimeChart({
  runs,
  drawdown = false,
  scale = "linear",
  onZoom,
  range,
}: {
  runs: BacktestResult[];
  drawdown?: boolean;
  scale?: "linear" | "log";
  range?: string[] | null;
  onZoom?: (range: string[]) => void;
}) {
  const data = useMemo(() => timeline(runs, drawdown), [runs, drawdown]);
  const visible = useMemo(
    () => (range ? data.filter((p) => p.date >= range[0] && p.date <= range[1]) : data),
    [data, range],
  );
  const spanDays =
    (Date.parse(String(visible.at(-1)?.date)) - Date.parse(String(visible[0]?.date))) / 86400000;
  const step = spanDays > 730 ? 4 : spanDays > 75 ? 7 : 10;
  const dates = visible.map((p) => String(p.date));
  const ticks = dates.filter((d, i) => i === 0 || d.slice(0, step) !== dates[i - 1].slice(0, step));
  const calendar = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...(step === 7 ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" }),
  });
  const drag = useRef<string | null>(null);
  const [selection, setSelection] = useState<string[] | null>(null);
  return (
    <div className={drawdown ? "plot small-plot" : "plot equity-plot"}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          throttledEvents={[]}
          data={visible}
          margin={{ top: 9, right: 8, left: 0, bottom: 0 }}
          onMouseDown={(e) => {
            if (onZoom && e.activeLabel) drag.current = String(e.activeLabel);
          }}
          onMouseMove={(e) => {
            if (drag.current && e.activeLabel) setSelection([drag.current, String(e.activeLabel)]);
          }}
          onMouseUp={(e) => {
            if (drag.current && e.activeLabel && e.activeLabel !== drag.current)
              onZoom?.([drag.current, String(e.activeLabel)].sort());
            drag.current = null;
            setSelection(null);
          }}
          onMouseLeave={() => {
            drag.current = null;
            setSelection(null);
          }}
          onDoubleClick={(e) => {
            if (!onZoom || !e.activeLabel) return;
            const index = visible.findIndex((p) => p.date === e.activeLabel);
            const span = Math.max(1, Math.floor(visible.length / 4));
            onZoom([
              String(visible[Math.max(0, index - span)].date),
              String(visible[Math.min(visible.length - 1, index + span)].date),
            ]);
          }}
        >
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="date" hide height={0} />
          <XAxis
            xAxisId="calendar"
            dataKey="date"
            ticks={ticks}
            minTickGap={22}
            tickFormatter={(v) => (step === 4 ? String(v).slice(0, 4) : calendar.format(new Date(v)))}
            tickLine={false}
            tickMargin={9}
          />
          <YAxis
            width={drawdown ? 46 : 68}
            scale={scale}
            domain={drawdown ? ["auto", 0] : ["auto", "auto"]}
            tickCount={drawdown ? 6 : 7}
            tickFormatter={drawdown ? (v) => v + "%" : moneyTick}
            tickLine={false}
          />
          <Tooltip formatter={(v) => (drawdown ? Number(v).toFixed(2) + "%" : currency(Number(v)))} />
          {runs.map((r) => (
            <Line
              key={r.strategy}
              dataKey={r.strategy}
              name={r.strategy_label}
              stroke={STRATEGY_COLORS[r.strategy]}
              strokeWidth={drawdown ? 1.45 : 2}
              dot={false}
              activeDot={{ r: 3 }}
              isAnimationActive={false}
            />
          ))}
          {selection && (
            <ReferenceArea x1={selection[0]} x2={selection[1]} fill="var(--accent)" fillOpacity={0.18} />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// Bar chart of each strategy's return per calendar year.
function Annual({ runs }: { runs: BacktestResult[] }) {
  const data = runs[0].annual_returns.map(({ year }, i) =>
    Object.fromEntries([["year", year], ...runs.map((r) => [r.strategy, r.annual_returns[i].return_pct])]),
  );
  return (
    <Panel title="Annual Returns" hint="Return during each calendar year within the test period.">
      <div className="plot small-plot">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            barGap={1}
            barCategoryGap="14%"
            margin={{ top: 9, right: 4, left: 0, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="year" tickLine={false} tickMargin={8} />
            <YAxis width={42} tickFormatter={(v) => v + "%"} tickLine={false} />
            <Tooltip formatter={(v) => percent(Number(v))} cursor={{ fill: "var(--grid)", opacity: 0.4 }} />
            {runs.map((r) => (
              <Bar
                key={r.strategy}
                dataKey={r.strategy}
                name={r.strategy_label}
                fill={STRATEGY_COLORS[r.strategy]}
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

// Month-by-month return grid for one strategy at a time (pick which one
// from the dropdown). Darker green/red just means a bigger move either way.
function Heatmap({ runs }: { runs: BacktestResult[] }) {
  const [strategy, setStrategy] = useState("macd");
  const run = runs.find((r) => r.strategy === strategy) || runs[0];
  const [active, setActive] = useState("");
  const values = new Map(run.monthly_returns.map((m) => [m.year + "-" + m.month, m.return_pct]));
  return (
    <Panel
      title="Monthly Returns Heatmap"
      controls={
        <label className="heat-select">
          <select
            aria-label="Heatmap strategy"
            value={run.strategy}
            onChange={(e) => {
              setStrategy(e.target.value);
              setActive("");
            }}
          >
            {runs.map((r) => (
              <option key={r.strategy} value={r.strategy}>
                {r.strategy_label}
              </option>
            ))}
          </select>
          <ChevronDown size={12} />
        </label>
      }
    >
      <div className="heat-scroll">
        <table className="heat">
          <thead>
            <tr>
              <th aria-label="Year" />
              {months.map((m) => (
                <th key={m}>{m}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {run.annual_returns.map(({ year }) => (
              <tr key={year}>
                <th scope="row">{year}</th>
                {months.map((month, i) => {
                  const v = values.get(year + "-" + (i + 1));
                  if (v === undefined)
                    return <td key={month} className="missing" title="Outside test period" />;
                  const label = month + " " + year + " · " + percent(v);
                  const color = `color-mix(in srgb, ${v >= 0 ? "var(--heat-up)" : "var(--heat-down)"} ${Math.min(100, Math.abs(v) * 10)}%, var(--heat-neutral))`;
                  return (
                    <td key={month}>
                      <button
                        type="button"
                        aria-label={label}
                        title={label}
                        style={{ background: color }}
                        onFocus={() => setActive(label)}
                        onMouseEnter={() => setActive(label)}
                        onClick={() => setActive(label)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="heat-key">
        <span>≤ −10%</span>
        <i />
        <span>≥ +10%</span>
      </div>
      <div className="heat-reading" aria-live="polite">
        {active || "Select a month for its return"}
      </div>
    </Panel>
  );
}

// Everything shown after a Compare Strategies run: highlight cards, the
// equity curve, the results table, and the drawdown/annual/heatmap panels.
export function ComparisonResults({ runs }: { runs: BacktestResult[] }) {
  const [scale, setScale] = useState<"linear" | "log">("linear");
  const [range, setRange] = useState<string[] | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const visibleRuns = useMemo(() => runs.filter((r) => !hidden.includes(r.strategy)), [runs, hidden]);
  return (
    <>
      <Highlights runs={runs} />
      <div className="primary-grid">
        <Panel
          title="Equity Curve Comparison"
          hint="Portfolio value at each trading day's close. Drag a range or double-click to zoom."
          controls={
            <>
              {range && (
                <button className="quiet" onClick={() => setRange(null)}>
                  Reset zoom
                </button>
              )}
              <div className="segments">
                {(["linear", "log"] as const).map((s) => (
                  <button key={s} aria-pressed={scale === s} onClick={() => setScale(s)}>
                    {s === "log" ? "Log" : "Linear"}
                  </button>
                ))}
              </div>
            </>
          }
        >
          <div className="series-key" role="group" aria-label="Equity chart series">
            {runs.map((r) => {
              const shown = !hidden.includes(r.strategy);
              return (
                <button
                  key={r.strategy}
                  type="button"
                  aria-pressed={shown}
                  disabled={shown && visibleRuns.length === 1}
                  title={
                    shown && visibleRuns.length === 1
                      ? "One series must stay visible"
                      : (shown ? "Hide " : "Show ") + r.strategy_label
                  }
                  onClick={() =>
                    setHidden(shown ? [...hidden, r.strategy] : hidden.filter((s) => s !== r.strategy))
                  }
                >
                  <i style={{ background: STRATEGY_COLORS[r.strategy] }} />
                  {r.strategy_label}
                </button>
              );
            })}
          </div>
          <TimeChart runs={visibleRuns} scale={scale} range={range} onZoom={setRange} />
        </Panel>
        <Performance runs={runs} />
      </div>
      <div className="secondary-grid">
        <Panel
          title="Drawdown Comparison"
          hint="Percentage below each strategy’s previous peak portfolio value."
        >
          <TimeChart runs={runs} drawdown />
        </Panel>
        <Annual runs={runs} />
        <Heatmap runs={runs} />
      </div>
    </>
  );
}

// One small equity-curve panel per strategy from the latest comparison,
// so you can look at each one on its own instead of all overlaid together.
export function Analytics({ runs }: { runs: BacktestResult[] }) {
  return (
    <div className="dashboard">
      <Highlights runs={runs} />
      <div className="analytics-grid">
        {runs.map((r) => (
          <Panel key={r.strategy} title={r.strategy_label}>
            <TimeChart runs={[r]} />
            <div className="chart-note">
              Ending value <b>{currency(r.ending_value)}</b> · Return <b>{percent(r.total_return_pct)}</b>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}
