from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.routers import backtest as routes


def prices(rows):
    return [SimpleNamespace(date=date(2024, 1, day), open=Decimal(price), close=Decimal(price),
                            high=Decimal(price), low=Decimal(price))
            for day, price in rows]


def test_identical_endpoints_with_each_stocks_own_sessions(monkeypatch):
    series = {
        "AAA": prices([(2, 3), (3, 10), (4, 10), (5, 14), (8, 20)]),
        "BBB": prices([(3, 40), (5, 10), (8, 5), (9, 30)]),
    }
    monkeypatch.setattr(routes, "load_price_history", lambda symbol, start, end: series[symbol])
    req = routes.StockCompareRequest(symbols=["BBB", "aaa"], strategy="buy_and_hold", starting_cash=1000)
    result = routes.compare_stocks(req)
    assert (result["start_date"], result["end_date"]) == (date(2024, 1, 3), date(2024, 1, 8))
    first, second = result["stocks"]
    assert (first["symbol"], first["total_return_pct"], first["trading_days"]) == ("AAA", 100, 4)
    assert (second["symbol"], second["total_return_pct"], second["trading_days"]) == ("BBB", -50, 3)
    assert [p["date"] for p in first["history"]] == ["2024-01-03", "2024-01-04", "2024-01-05", "2024-01-08"]
    assert [p["date"] for p in second["history"]] == ["2024-01-03", "2024-01-05", "2024-01-08"]


@pytest.mark.parametrize("strategy", routes.STRATEGY_LABELS)
def test_stock_metrics_match_individual_backtests(monkeypatch, strategy):
    bars = prices([(d, 10 + d % 5) for d in range(1, 31)])
    monkeypatch.setattr(routes, "load_price_history", lambda symbol, start, end: bars)
    settings = dict(strategy=strategy, starting_cash=4567, short_window=2, long_window=5)
    rows = routes.compare_stocks(routes.StockCompareRequest(symbols=["AAA", "BBB"], **settings))["stocks"]
    for row in rows:
        single = routes.backtest(routes.BacktestRequest(symbol=row["symbol"], **settings))
        assert [(p["date"], p["value"]) for p in row["history"]] == [(p["date"], p["value"]) for p in single["equity_curve"]]
        assert [{"date": p["date"], "drawdown_pct": p["drawdown_pct"]} for p in row["history"]] == single["drawdown_curve"]
        for metric in ("total_return_pct", "ending_value", "sharpe_ratio", "max_drawdown_pct", "trade_count"):
            assert row[metric] == single[metric]


@pytest.mark.parametrize("symbols", [["AAA"], ["aaa", " AAA "]])
def test_reject_invalid_selection(symbols):
    with pytest.raises(ValidationError):
        routes.StockCompareRequest(symbols=symbols, strategy="buy_and_hold")


@pytest.mark.parametrize("other_days", [[], [7], [6, 7], [4, 7]])
def test_short_or_disjoint_history_has_no_ranking(monkeypatch, other_days):
    series = {"AAA": prices([(2, 1), (3, 2), (4, 3)]), "BBB": prices([(day, 10) for day in other_days])}
    monkeypatch.setattr(routes, "load_price_history", lambda symbol, start, end: series[symbol])
    with pytest.raises(HTTPException) as error:
        routes.compare_stocks(routes.StockCompareRequest(symbols=["AAA", "BBB"], strategy="buy_and_hold"))
    assert error.value.status_code == 422
