"use client";

import { useEffect, useState } from "react";
import { BookmarkPlus, Play, Trash2 } from "lucide-react";
import {
  api,
  post,
  currency,
  STRATEGY_LABELS,
  type Comparison,
  type SavedRun,
  type SingleRun,
} from "./ledger";

// Saved Backtests page: save the settings of your last run, see everything
// you've saved before, re-run one with one click, or delete it.
export function RunLibrary({
  comparison,
  single,
  running,
  onOpen,
}: {
  running: boolean;
  comparison: Comparison | null;
  single: SingleRun | null;
  onOpen: (entry: SavedRun) => Promise<void>;
}) {
  const [entries, setEntries] = useState<SavedRun[]>([]);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<SavedRun[]>("saved", { signal: controller.signal })
      .then(setEntries)
      .catch((e) => {
        if (!controller.signal.aborted) setMessage(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, []);
  async function act(operation: () => Promise<unknown>, success = "") {
    setBusy(true);
    setMessage("");
    try {
      await operation();
      setEntries(await api<SavedRun[]>("saved"));
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <header className="panel-title">
        <h2>Saved runs</h2>
      </header>
      <div className="library-actions">
        {comparison && (
          <button disabled={busy} onClick={() => act(() => post("saved", comparison), "Comparison saved.")}>
            <BookmarkPlus size={16} />
            Save latest comparison
          </button>
        )}
        {single && (
          <button disabled={busy} onClick={() => act(() => post("saved", single), "Backtest saved.")}>
            <BookmarkPlus size={16} />
            Save latest backtest
          </button>
        )}
      </div>
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {entries.length ? (
        <ul className="saved-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <div>
                <b>
                  {entry.parameters.symbol} ·{" "}
                  {entry.kind === "backtest"
                    ? STRATEGY_LABELS[entry.parameters.strategy]
                    : entry.parameters.strategies.map((s) => STRATEGY_LABELS[s]).join(", ")}
                </b>
                <small>
                  {entry.parameters.start_date || "First trading day"} →{" "}
                  {entry.parameters.end_date || "Last trading day"} ·{" "}
                  {currency(entry.parameters.starting_cash)}
                </small>
              </div>
              <button disabled={busy || running} onClick={() => void onOpen(entry)}>
                <Play size={14} />
                Run again
              </button>
              <button
                disabled={busy}
                aria-label="Remove saved run"
                onClick={() =>
                  act(() => api("saved/" + entry.id, { method: "DELETE" }), "Saved run removed.")
                }
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="notice">
          {busy
            ? "Loading saved runs…"
            : "Save a completed run to reuse its ticker, dates, capital, and strategy settings."}
        </p>
      )}
    </section>
  );
}
