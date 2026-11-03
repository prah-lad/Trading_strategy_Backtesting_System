from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.backtest import (
    buy_and_hold,
    load_price_history,
    max_drawdown,
    rsi_strategy,
    run_backtest,
    sma_crossover,
)
from app.database import SessionLocal
from app.models import Ticker

router = APIRouter(prefix="/api", tags=["backtest"])


class BacktestRequest(BaseModel):
    symbol: str
    strategy: Literal["buy_and_hold", "sma_crossover", "rsi"]
    short_window: int = 20
    long_window: int = 50
    rsi_window: int = 14
    oversold: int = 30
    overbought: int = 70


def _build_strategy(req: BacktestRequest):
    if req.strategy == "buy_and_hold":
        return buy_and_hold()
    if req.strategy == "sma_crossover":
        return sma_crossover(req.short_window, req.long_window)
    return rsi_strategy(req.rsi_window, req.oversold, req.overbought)


@router.get("/tickers")
def list_tickers():
    session = SessionLocal()
    try:
        tickers = session.query(Ticker).order_by(Ticker.symbol).all()
        return [t.symbol for t in tickers]
    finally:
        session.close()


@router.post("/backtest")
def backtest(req: BacktestRequest):
    strategy = _build_strategy(req)
    try:
        result = run_backtest(req.symbol, strategy)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))

    start_value = float(result.equity_curve[0][1])
    end_value = float(result.equity_curve[-1][1])
    max_dd_pct, drawdown_curve = max_drawdown(result.equity_curve)
    bars = load_price_history(req.symbol)

    return {
        "symbol": req.symbol.upper(),
        "strategy": req.strategy,
        "starting_value": start_value,
        "ending_value": end_value,
        "total_return_pct": (end_value - start_value) / start_value * 100,
        "max_drawdown_pct": float(max_dd_pct),
        "equity_curve": [
            {"date": d.isoformat(), "value": float(v)} for d, v in result.equity_curve
        ],
        "drawdown_curve": [
            {"date": d.isoformat(), "drawdown_pct": float(dd)} for d, dd in drawdown_curve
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
        "trade_count": len(result.trades),
    }
