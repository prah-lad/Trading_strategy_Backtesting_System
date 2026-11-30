from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models import Ticker
from app.routers import backtest as routes


def test_comparison_shares_history_and_matches_individual_backtests(monkeypatch):
    bars = [
        SimpleNamespace(date=date(2024, 1, 1) + timedelta(days=i),
                        open=Decimal(100 + i), close=Decimal(101 + i))
        for i in range(60)
    ]
    reads = []

    def history(symbol, start, end):
        reads.append((symbol, start, end))
        return bars

    monkeypatch.setattr(routes, "load_price_history", history)
    comparison = routes.compare(routes.CompareRequest(symbol="TEST"))
    assert len(reads) == 1
    assert len(comparison) == 6
    for row in comparison:
        single = routes.backtest(routes.BacktestRequest(symbol="TEST", strategy=row["strategy"]))
        assert row == single


def test_save_reopen_and_remove_custom_strategy(monkeypatch):
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine)
    monkeypatch.setattr(routes, "SessionLocal", sessions)
    with sessions.begin() as session:
        session.add(Ticker(symbol="TEST"))

    parameters = routes.BacktestRequest(
        symbol="TEST", strategy="sma_crossover", short_window=8, long_window=24,
        start_date=date(2022, 1, 1), end_date=date(2023, 1, 1), starting_cash=15000,
    )
    entry = routes.save_backtest(parameters)
    saved, = routes.list_saved()
    assert saved["id"] == entry["id"]
    assert saved["kind"] == "backtest"
    assert routes.BacktestRequest(**saved["parameters"]) == parameters
    routes.remove_saved(entry["id"])
    assert routes.list_saved() == []


@pytest.mark.parametrize("changes", [
    {"starting_cash": 0},
    {"start_date": "2024-01-15", "end_date": "2024-01-01"},
    {"strategies": []},
    {"strategies": ["rsi", "rsi"]},
])
def test_invalid_comparison_settings(changes):
    with pytest.raises(ValidationError):
        routes.CompareRequest(symbol="TEST", **changes)


def test_saved_library_keeps_supported_parts_of_retired_strategies(monkeypatch):
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine)
    monkeypatch.setattr(routes, "SessionLocal", sessions)
    with sessions.begin() as session:
        for kind, selection in [
            ("compare", {"strategies": ["rsi", "retired", "macd"]}),
            ("backtest", {"strategy": "retired"}),
            ("compare", {"strategies": ["retired"]}),
        ]:
            session.add(routes.SavedBacktest(kind=kind, parameters={
                "symbol": "AAPL", "starting_cash": 20000, "retired_settings": {}, **selection,
            }))

    saved, = routes.list_saved()
    request = routes.CompareRequest(**saved["parameters"])
    assert request.strategies == ["rsi", "macd"]
    assert request.starting_cash == 20000
    with sessions() as session:
        assert session.query(routes.SavedBacktest).count() == 3
