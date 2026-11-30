from datetime import date as Date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.backtest import (
    annual_returns,
    bollinger_bands_strategy,
    buy_and_hold,
    cagr,
    load_price_history,
    macd_strategy,
    max_drawdown,
    monthly_returns,
    monthly_sma_strategy,
    rsi_strategy,
    run_backtest,
    sharpe_ratio,
    sma_crossover,
    win_rate,
)
from app.database import SessionLocal
from app.models import SavedBacktest, Ticker

router = APIRouter(prefix="/api", tags=["backtest"])

STRATEGY_LABELS = {
    "buy_and_hold": "Buy & Hold",
    "sma_crossover": "SMA Crossover",
    "rsi": "RSI",
    "macd": "MACD",
    "bollinger_bands": "Bollinger Bands",
    "monthly_sma": "Monthly SMA",
}

# Display names for the known tickers -- cosmetic only, the engine itself works off the symbol.
TICKER_NAMES = {
    "AAPL": "Apple Inc.",
    "MSFT": "Microsoft Corporation",
    "SPY": "SPDR S&P 500 ETF Trust",
    "NVDA": "NVIDIA Corporation",
    "QQQ": "Invesco QQQ Trust",
    "AMZN": "Amazon.com, Inc.",
    "GOOGL": "Alphabet Inc.",
    "META": "Meta Platforms, Inc.",
    "TSLA": "Tesla, Inc.",
    "JPM": "JPMorgan Chase & Co.",
    "XOM": "Exxon Mobil Corporation",
    "KO": "The Coca-Cola Company",
    "INTC": "Intel Corporation",
    "PARA": "Paramount Global",
    "PYPL": "PayPal Holdings, Inc.",
    "NFLX": "Netflix, Inc.",
    "DIS": "The Walt Disney Company",
    "WMT": "Walmart Inc.",
    "V": "Visa Inc.",
    "BA": "The Boeing Company",
    "PFE": "Pfizer Inc.",
}


StrategyName = Literal["buy_and_hold", "sma_crossover", "rsi", "macd", "bollinger_bands", "monthly_sma"]


class RunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start_date: Date | None = None
    end_date: Date | None = None
    starting_cash: float = Field(default=10000, gt=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def check_dates(self):
        if self.start_date and self.end_date and self.start_date >= self.end_date:
            raise ValueError("End date must be after start date.")
        return self


class StrategyRequest(RunRequest):
    strategy: StrategyName
    short_window: int = Field(default=20, ge=1)
    long_window: int = Field(default=50, ge=2)
    rsi_window: int = Field(default=14, ge=1)
    oversold: int = Field(default=30, ge=0, le=100)
    overbought: int = Field(default=70, ge=0, le=100)
    macd_fast: int = Field(default=12, ge=1)
    macd_slow: int = Field(default=26, ge=2)
    macd_signal: int = Field(default=9, ge=1)
    bb_window: int = Field(default=20, ge=2)
    bb_std: int = Field(default=2, ge=1)
    monthly_sma_window: int = Field(default=10, ge=2)

    @model_validator(mode="after")
    def check_parameters(self):
        if self.strategy == "sma_crossover" and self.short_window >= self.long_window:
            raise ValueError("Short window must be smaller than long window.")
        if self.strategy == "rsi" and self.oversold >= self.overbought:
            raise ValueError("Oversold must be below overbought.")
        if self.strategy == "macd" and self.macd_fast >= self.macd_slow:
            raise ValueError("Fast EMA must be smaller than slow EMA.")
        return self


class BacktestRequest(StrategyRequest):
    symbol: str = Field(min_length=1, max_length=10)


StockSymbol = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=1, max_length=10)]


class StockCompareRequest(StrategyRequest):
    symbols: list[StockSymbol] = Field(min_length=2)

    @model_validator(mode="after")
    def check_symbols(self):
        if len(set(self.symbols)) != len(self.symbols):
            raise ValueError("Select at least two different stocks without duplicates.")
        return self


class CompareRequest(RunRequest):
    symbol: str = Field(min_length=1, max_length=10)
    strategies: list[StrategyName] = Field(default_factory=lambda: list(STRATEGY_LABELS), min_length=1, max_length=len(STRATEGY_LABELS))

    @field_validator("strategies", mode="before")
    @classmethod
    def default_selection(cls, value):
        return list(STRATEGY_LABELS) if value is None else value

    @model_validator(mode="after")
    def check_selection(self):
        if len(set(self.strategies)) != len(self.strategies):
            raise ValueError("Each strategy can only be selected once.")
        return self


def _build_strategy(req: StrategyRequest):
    if req.strategy == "buy_and_hold":
        return buy_and_hold()
    if req.strategy == "sma_crossover":
        return sma_crossover(req.short_window, req.long_window)
    if req.strategy == "rsi":
        return rsi_strategy(req.rsi_window, req.oversold, req.overbought)
    if req.strategy == "macd":
        return macd_strategy(req.macd_fast, req.macd_slow, req.macd_signal)
    if req.strategy == "bollinger_bands":
        return bollinger_bands_strategy(req.bb_window, req.bb_std)
    return monthly_sma_strategy(req.monthly_sma_window)


def _performance_metrics(result):
    start_value = float(result.equity_curve[0][1])
    end_value = float(result.equity_curve[-1][1])
    max_dd_pct, drawdown_curve = max_drawdown(result.equity_curve)
    win_rate_pct = win_rate(result.trades)

    return {
        "starting_value": start_value,
        "ending_value": end_value,
        "total_return_pct": (end_value - start_value) / start_value * 100,
        "cagr_pct": float(cagr(result.equity_curve)),
        "max_drawdown_pct": float(max_dd_pct),
        "sharpe_ratio": float(sharpe_ratio(result.equity_curve)),
        "win_rate_pct": float(win_rate_pct) if win_rate_pct is not None else None,
        "trade_count": len(result.trades),
    }, drawdown_curve


def _run_backtest_response(
    symbol: str,
    strategy_name: str,
    strategy,
    start_date: Date | None = None,
    end_date: Date | None = None,
    starting_cash: float = 10000.0,
    bars=None,
) -> dict:
    if bars is None:
        bars = load_price_history(symbol, start_date, end_date)
    try:
        result = run_backtest(
            symbol, strategy, starting_cash=Decimal(str(starting_cash)), start_date=start_date, end_date=end_date, bars=bars,
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))

    metrics, drawdown_curve = _performance_metrics(result)
    return {
        "symbol": symbol.upper(),
        "strategy": strategy_name,
        "strategy_label": STRATEGY_LABELS[strategy_name],
        **metrics,
        "equity_curve": [
            {"date": d.isoformat(), "value": float(v)} for d, v in result.equity_curve
        ],
        "drawdown_curve": [
            {"date": d.isoformat(), "drawdown_pct": float(dd)} for d, dd in drawdown_curve
        ],
        "annual_returns": [
            {"year": year, "return_pct": float(pct)} for year, pct in annual_returns(result.equity_curve)
        ],
        "monthly_returns": [
            {"year": year, "month": month, "return_pct": float(pct)}
            for year, month, pct in monthly_returns(result.equity_curve)
        ],
        "price_history": [
            {"date": b.date.isoformat(), "close": float(b.close)} for b in bars
        ],
        "trades": [
            {
                "date": t.date.isoformat(),
                "action": t.action,
                "price": float(t.price),
                "shares": t.shares,
            }
            for t in result.trades
        ],
    }


@router.get("/tickers")
def list_tickers():
    session = SessionLocal()
    try:
        tickers = session.query(Ticker).order_by(Ticker.symbol).all()
        return [{"symbol": t.symbol, "name": TICKER_NAMES.get(t.symbol, t.symbol)} for t in tickers]
    finally:
        session.close()


@router.post("/backtest")
def backtest(req: BacktestRequest):
    strategy = _build_strategy(req)
    return _run_backtest_response(
        req.symbol, req.strategy, strategy, req.start_date, req.end_date, req.starting_cash
    )


# Runs every selected strategy on one ticker. Loads the price history once
# and reuses it for all of them instead of hitting the database per strategy.
@router.post("/compare")
def compare(req: CompareRequest):
    bars = load_price_history(req.symbol, req.start_date, req.end_date)
    return [
        _run_backtest_response(
            req.symbol, name, _build_strategy(StrategyRequest(strategy=name)),
            req.start_date, req.end_date, req.starting_cash, bars=bars,
        )
        for name in req.strategies
    ]


# Runs one strategy on several tickers so they can be ranked against each
# other. Different tickers have different amounts of history (some start
# trading decades apart), so this finds the trading days every selected
# ticker has in common and only backtests over that shared window -- that
# way it's an apples-to-apples comparison, not just whoever has more years.
@router.post("/compare-stocks")
def compare_stocks(req: StockCompareRequest):
    histories = {}
    common_dates = None
    for symbol in req.symbols:
        bars = load_price_history(symbol, req.start_date, req.end_date)
        dates = {bar.date for bar in bars if req.start_date is None or bar.date >= req.start_date}
        if len(dates) < 2:
            raise HTTPException(422, f"{symbol} has fewer than two prices in the requested period.")
        histories[symbol] = bars
        common_dates = dates if common_dates is None else common_dates.intersection(dates)

    if len(common_dates) < 2:
        raise HTTPException(422, "The selected stocks need at least two overlapping trading dates.")

    start, end = min(common_dates), max(common_dates)
    stocks = []
    for symbol, bars in histories.items():
        # Use identical endpoints, keeping each security's own intervening sessions.
        result = run_backtest(symbol, _build_strategy(req), Decimal(str(req.starting_cash)), start, end, bars=bars)
        metrics, drawdowns = _performance_metrics(result)
        history = [
            {"date": day.isoformat(), "value": float(value), "drawdown_pct": float(drawdown)}
            for (day, value), (_, drawdown) in zip(result.equity_curve, drawdowns, strict=True)
        ]
        stocks.append({"symbol": symbol, "trading_days": len(history), "history": history, **metrics})

    return {
        "start_date": start,
        "end_date": end,
        "strategy": req.strategy,
        "stocks": sorted(stocks, key=lambda stock: -stock["total_return_pct"]),
    }


# Just remembers a backtest/comparison's settings (ticker, dates, strategy,
# parameters) so it can be re-run later from the Saved Backtests page.
@router.post("/saved", status_code=201)
def save_backtest(req: BacktestRequest | CompareRequest):
    with SessionLocal.begin() as session:
        if not session.query(Ticker).filter_by(symbol=req.symbol.upper()).first():
            raise HTTPException(404, "Unknown ticker.")
        entry = SavedBacktest(
            kind="backtest" if isinstance(req, BacktestRequest) else "compare",
            parameters=req.model_dump(mode="json"),
        )
        session.add(entry)
        session.flush()
        return {"id": entry.id}


@router.get("/saved")
def list_saved():
    with SessionLocal() as session:
        entries = []
        for row in session.query(SavedBacktest).order_by(SavedBacktest.id.desc()):
            # Drop anything that doesn't match today's schema (an old saved run
            # could reference a field or strategy that's since been renamed or
            # removed) so one stale entry can't break this whole page.
            model = CompareRequest if row.kind == "compare" else BacktestRequest
            params = {k: v for k, v in row.parameters.items() if k in model.model_fields}
            if row.kind == "compare":
                params["strategies"] = [s for s in params["strategies"] if s in STRATEGY_LABELS]
                if not params["strategies"]:
                    continue
            elif params["strategy"] not in STRATEGY_LABELS:
                continue
            entries.append({"id": row.id, "kind": row.kind, "parameters": params, "created_at": row.created_at})
        return entries


@router.delete("/saved/{entry_id}", status_code=204)
def remove_saved(entry_id: int):
    with SessionLocal.begin() as session:
        entry = session.get(SavedBacktest, entry_id)
        if entry is None:
            raise HTTPException(404, "Saved backtest does not exist.")
        session.delete(entry)
