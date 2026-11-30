"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CalendarDays, Check, ChevronDown, Play, Plus, X } from "lucide-react";
import {
  ALL_STRATEGIES,
  STRATEGY_COLORS,
  STRATEGY_LABELS,
  type Comparison,
  type Strategy,
  type TickerInfo,
} from "./ledger";
import styles from "./comparison-controls.module.css";

type Props = {
  draft: Comparison;
  tickers: TickerInfo[];
  loading: boolean;
  onSymbol: (value: string) => void;
  onStart: (value: string) => void;
  onEnd: (value: string) => void;
  onCapital: (value: number) => void;
  onStrategies: (value: Strategy[]) => void;
  onRun: () => void;
};

const monthYear = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

// The settings bar at the top of Compare Strategies: ticker, date range,
// starting capital, and which strategies are selected (shown as chips you
// can remove, with a dropdown to add more).
export function ComparisonControls({
  draft,
  tickers,
  loading,
  onSymbol,
  onStart,
  onEnd,
  onCapital,
  onStrategies,
  onRun,
}: Props) {
  const [open, setOpen] = useState<"dates" | "capital" | "strategies" | null>(null);
  const active = useRef<HTMLDivElement>(null);
  const capitalInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const { start_date: start, end_date: end, strategies } = draft;
  const invalidDates = !!(start && end && start >= end);
  const available = ALL_STRATEGIES.filter((s) => !strategies.includes(s));
  const period =
    (start ? monthYear.format(new Date(start)) : "First trading day") +
    " – " +
    (end ? monthYear.format(new Date(end)) : "Last trading day");

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (!active.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  function close() {
    active.current?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus();
    setOpen(null);
  }

  return (
    <form
      className={styles.toolbar}
      aria-label="Comparison settings"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          close();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalidDates && strategies.length && tickers.length && !loading) {
          setOpen(null);
          onRun();
        }
      }}
    >
      <div className={styles.fields}>
        <div className={styles.selectWrap}>
          <select aria-label="Ticker" value={draft.symbol} onChange={(e) => onSymbol(e.target.value)}>
            {tickers.map((t) => (
              <option key={t.symbol} value={t.symbol}>
                {t.symbol} – {t.name}
              </option>
            ))}
          </select>
          <ChevronDown size={15} aria-hidden="true" />
        </div>

        <div className={styles.field} ref={open === "dates" ? active : null}>
          <button
            type="button"
            className={styles.range}
            aria-label={`Date range: ${period}`}
            title={`${start || "First trading day"} – ${end || "Last trading day"}`}
            aria-expanded={open === "dates"}
            onClick={() => setOpen(open === "dates" ? null : "dates")}
          >
            {period}
            <CalendarDays size={16} />
          </button>
          {open === "dates" && (
            <div className={styles.popup}>
              <label>
                Start date
                <input
                  type="date"
                  value={start || ""}
                  max={end || undefined}
                  onChange={(e) => onStart(e.target.value)}
                />
              </label>
              <label>
                End date
                <input
                  type="date"
                  value={end || ""}
                  min={start || undefined}
                  onChange={(e) => onEnd(e.target.value)}
                />
              </label>
              <button type="button" onClick={close} className={styles.done}>
                Done
              </button>
            </div>
          )}
        </div>

        <div className={styles.money} ref={open === "capital" ? active : null}>
          <span aria-hidden="true">$</span>
          <div className={styles.amount}>
            <input
              ref={capitalInput}
              type="number"
              aria-label="Initial Capital"
              min="0.01"
              step="0.01"
              required
              value={draft.starting_cash || ""}
              onChange={(e) => onCapital(Number(e.target.value))}
            />
            <span aria-hidden="true">
              {draft.starting_cash ? numberFormat.format(draft.starting_cash) : ""}
            </span>
          </div>
          <button
            type="button"
            className={styles.presets}
            aria-label="Capital presets"
            aria-expanded={open === "capital"}
            onClick={() => setOpen(open === "capital" ? null : "capital")}
          >
            <ChevronDown size={15} />
          </button>
          {open === "capital" && (
            <div className={styles.popup}>
              {[10000, 25000, 50000, 100000].map((amount) => (
                <button
                  type="button"
                  key={amount}
                  onClick={() => {
                    onCapital(amount);
                    close();
                  }}
                >
                  ${numberFormat.format(amount)}
                  {amount === draft.starting_cash && <Check size={14} />}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setOpen(null);
                  capitalInput.current?.focus();
                  capitalInput.current?.select();
                }}
              >
                Custom amount…
              </button>
            </div>
          )}
        </div>

        <button
          type="submit"
          className="run-button"
          disabled={loading || !tickers.length || !strategies.length || invalidDates}
        >
          <Play size={14} fill="currentColor" />
          {loading ? "Running…" : "Run Comparison"}
        </button>
      </div>
      {invalidDates && (
        <p className={styles.error} role="alert">
          End date must be after start date.
        </p>
      )}

      <div className={styles.strategies} role="group" aria-label="Comparison strategies">
        {strategies.map((s) => (
          <button
            type="button"
            key={s}
            className={styles.chip}
            aria-label={`Remove ${STRATEGY_LABELS[s]}`}
            style={{ "--strategy-color": STRATEGY_COLORS[s] } as CSSProperties}
            onClick={() => {
              onStrategies(strategies.filter((selected) => selected !== s));
              requestAnimationFrame(() => addButton.current?.focus());
            }}
          >
            <Check size={14} />
            {STRATEGY_LABELS[s]}
            <X size={13} />
          </button>
        ))}
        <div className={styles.field} ref={open === "strategies" ? active : null}>
          <button
            type="button"
            ref={addButton}
            className={styles.add}
            aria-expanded={open === "strategies"}
            disabled={!available.length}
            title={!available.length ? "All available strategies are selected" : undefined}
            onClick={() => setOpen(open === "strategies" ? null : "strategies")}
          >
            <Plus size={16} />
            Add strategy
          </button>
          {open === "strategies" && (
            <div className={styles.popup}>
              {available.map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={() => {
                    onStrategies(ALL_STRATEGIES.filter((name) => name === s || strategies.includes(name)));
                    close();
                  }}
                >
                  <i style={{ background: STRATEGY_COLORS[s] }} />
                  {STRATEGY_LABELS[s]}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </form>
  );
}
