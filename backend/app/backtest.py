import sys
from dataclasses import dataclass
from datetime import date as Date
from decimal import Decimal

import matplotlib.pyplot as plt

from app.database import SessionLocal
from app.models import Ticker, PriceData

STARTING_CASH = Decimal("10000")


@dataclass
class Trade:
    date: Date
    action: str  # "BUY" or "SELL"
    shares: int
    price: Decimal
    cash_after: Decimal


@dataclass
class BacktestResult:
    equity_curve: list  # [(date, total_value), ...]
    trades: list        # [Trade, ...]


def load_price_history(symbol, start_date=None, end_date=None):
    """All stored bars for a ticker, oldest first, optionally restricted to a date range."""
    session = SessionLocal()
    try:
        query = (
            session.query(PriceData)
            .join(Ticker)
            .filter(Ticker.symbol == symbol.upper())
        )
        if start_date is not None:
            query = query.filter(PriceData.date >= start_date)
        if end_date is not None:
            query = query.filter(PriceData.date <= end_date)
        return query.order_by(PriceData.date).all()
    finally:
        session.close()


def run_backtest(symbol, strategy, starting_cash=STARTING_CASH, start_date=None, end_date=None, *, bars=None):
    """
    Day-by-day simulation for a single ticker, long-only, no leverage.

    strategy(bars_so_far) -> "BUY" | "SELL" | "HOLD"
        Called once per day with only the bars up to and including that day.
        The returned signal is executed at the *next* day's open, not the
        same day's close — that lag is what prevents look-ahead bias.

    start_date/end_date optionally restrict the simulation to a date range;
    the strategy still only ever sees bars up to and including the current
    day within that range, same look-ahead protection as the full history.
    `bars` can be passed in directly (e.g. so a comparison across several
    strategies, or several tickers clipped to a shared date range, only
    has to load price history once) instead of querying it here.
    """
    if bars is None:
        bars = load_price_history(symbol, start_date, end_date)

    cash = Decimal(starting_cash)
    shares = 0
    trades = []
    equity_curve = []
    pending_signal = None
    first_index = 0  # where the requested date range actually starts within `bars`

    for i, bar in enumerate(bars):
        if end_date and bar.date > end_date:
            break
        if start_date and bar.date < start_date:
            first_index = i + 1
            continue

        # Execute the signal decided on the previous day, at today's open.
        if pending_signal == "BUY" and cash > 0:
            affordable = int(cash // bar.open)
            if affordable > 0:
                cash -= affordable * bar.open
                shares += affordable
                trades.append(Trade(bar.date, "BUY", affordable, bar.open, cash))
        elif pending_signal == "SELL" and shares > 0:
            cash += shares * bar.open
            trades.append(Trade(bar.date, "SELL", shares, bar.open, cash))
            shares = 0
        pending_signal = None

        equity_curve.append((bar.date, cash + shares * bar.close))

        signal = strategy(bars[first_index:i + 1])
        if signal in ("BUY", "SELL"):
            pending_signal = signal

    if len(equity_curve) < 2:
        raise ValueError(f"not enough price history for {symbol} in that date range")
    return BacktestResult(equity_curve=equity_curve, trades=trades)


def sma(closes, window):
    """Simple moving average of the last `window` closes."""
    return sum(closes[-window:]) / window


def rsi(closes, window=14):
    """
    Relative Strength Index over the last `window` price changes.
    Uses a simple (non-Wilder-smoothed) average of gains/losses, which is
    easier to hand-verify than Wilder's exponential smoothing.
    Returns None if there isn't enough history yet.
    """
    if len(closes) < window + 1:
        return None
    changes = [closes[i] - closes[i - 1] for i in range(-window, 0)]
    avg_gain = sum((c for c in changes if c > 0), Decimal(0)) / window
    avg_loss = sum((-c for c in changes if c < 0), Decimal(0)) / window
    if avg_loss == 0:
        return Decimal(100) if avg_gain > 0 else Decimal(50)
    rs = avg_gain / avg_loss
    return 100 - (100 / (1 + rs))


def ema(closes, window):
    """
    Exponential moving average, seeded with a simple average of the
    oldest `window` values and smoothed forward from there. Only looks at
    the most recent `window * 2` closes (enough for the seed's influence
    to mostly fade out) so this stays cheap like the other indicators
    instead of needing the entire price history. Returns None if there
    isn't enough history yet.
    """
    recent = closes[-(window * 2):]
    if len(recent) < window:
        return None
    multiplier = Decimal(2) / (window + 1)
    value = sma(recent[:window], window)
    for close in recent[window:]:
        value = (close - value) * multiplier + value
    return value


def macd(closes, fast=12, slow=26, signal=9):
    """
    MACD line (fast EMA minus slow EMA) and its signal line (an EMA of the
    MACD line itself, smoothed over `signal` periods). Walks both EMAs
    forward together over a bounded window of history instead of
    recomputing each one from scratch at every step, so this stays cheap
    even on long price histories. Returns (macd_value, signal_value), or
    (None, None) if there isn't enough history yet.
    """
    lookback = signal * 2
    needed = slow + lookback
    if len(closes) < needed:
        return None, None

    window_closes = closes[-needed:]
    fast_mult = Decimal(2) / (fast + 1)
    slow_mult = Decimal(2) / (slow + 1)

    # Seed both EMAs so they line up at the same day (the end of the slow
    # seed window), then step them forward together one day at a time.
    slow_val = sma(window_closes[:slow], slow)
    fast_val = sma(window_closes[slow - fast : slow], fast)

    macd_series = []
    for close in window_closes[slow:]:
        fast_val = (close - fast_val) * fast_mult + fast_val
        slow_val = (close - slow_val) * slow_mult + slow_val
        macd_series.append(fast_val - slow_val)

    return macd_series[-1], ema(macd_series, signal)


def stdev(closes, window):
    """Population standard deviation of the last `window` closes."""
    recent = closes[-window:]
    mean = sum(recent) / window
    variance = sum((c - mean) ** 2 for c in recent) / window
    return variance.sqrt()


def bollinger_bands(closes, window=20, num_std=2):
    """
    Returns (lower_band, upper_band), `num_std` standard deviations below
    and above the `window`-day moving average. (None, None) if there
    isn't enough history yet.
    """
    if len(closes) < window:
        return None, None
    middle = sma(closes, window)
    band = stdev(closes, window) * num_std
    return middle - band, middle + band


def max_drawdown(equity_curve):
    """
    Tracks the running peak portfolio value and how far below it the
    portfolio currently sits, as a percentage. Returns (max_drawdown_pct,
    drawdown_curve), where drawdown_curve is [(date, drawdown_pct), ...]
    and every drawdown_pct is <= 0 (0 means at a new peak).
    """
    peak = equity_curve[0][1]
    max_dd = Decimal(0)
    drawdown_curve = []
    for d, value in equity_curve:
        peak = max(peak, value)
        drawdown_pct = (value - peak) / peak * 100
        max_dd = min(max_dd, drawdown_pct)
        drawdown_curve.append((d, drawdown_pct))
    return max_dd, drawdown_curve


def cagr(equity_curve):
    """
    Compound Annual Growth Rate: the constant yearly growth rate that would
    turn the starting value into the ending value over the actual number of
    years the backtest spans.
    """
    start_date, start_value = equity_curve[0]
    end_date, end_value = equity_curve[-1]
    years = Decimal((end_date - start_date).days) / Decimal(365)
    if years <= 0 or start_value <= 0:
        return Decimal(0)
    growth = end_value / start_value
    return (growth ** (Decimal(1) / years) - 1) * 100


def sharpe_ratio(equity_curve, trading_days_per_year=252):
    """
    Risk-adjusted return: the average daily return divided by its volatility
    (standard deviation), annualized. Assumes a 0% risk-free rate, a common
    simplification. Higher is better -- it rewards steady gains and punishes
    a bumpy ride, unlike total return alone.
    """
    values = [v for _, v in equity_curve]
    daily_returns = [(values[i] - values[i - 1]) / values[i - 1] for i in range(1, len(values))]
    if len(daily_returns) < 2:
        return Decimal(0)
    mean_return = sum(daily_returns) / len(daily_returns)
    variance = sum((r - mean_return) ** 2 for r in daily_returns) / len(daily_returns)
    daily_stdev = variance.sqrt()
    if daily_stdev == 0:
        return Decimal(0)
    return (mean_return / daily_stdev) * Decimal(trading_days_per_year).sqrt()


def win_rate(trades):
    """
    Percentage of completed round trips (a BUY followed by a later SELL)
    that were profitable. Returns None if there are no completed round
    trips yet (e.g. Buy & Hold, which never sells).
    """
    wins = 0
    round_trips = 0
    pending_buy_price = None
    for t in trades:
        if t.action == "BUY":
            pending_buy_price = t.price
        elif t.action == "SELL" and pending_buy_price is not None:
            round_trips += 1
            if t.price > pending_buy_price:
                wins += 1
            pending_buy_price = None
    if round_trips == 0:
        return None
    return Decimal(wins) / Decimal(round_trips) * 100


def annual_returns(equity_curve):
    """
    Percent return for each calendar year the backtest covers, carrying the
    previous year's ending value forward as the next year's starting point
    (so returns are continuous across the year boundary). Returns
    [(year, pct_return), ...].
    """
    years = {}
    for d, v in equity_curve:
        years.setdefault(d.year, []).append(v)

    results = []
    prev_year_end = None
    for year in sorted(years):
        year_values = years[year]
        start_value = prev_year_end if prev_year_end is not None else year_values[0]
        end_value = year_values[-1]
        pct = (end_value - start_value) / start_value * 100
        results.append((year, pct))
        prev_year_end = end_value
    return results


def monthly_returns(equity_curve):
    """
    Percent return for each (year, month) the backtest covers, same
    carry-forward logic as annual_returns. Returns [(year, month, pct), ...].
    """
    months = {}
    for d, v in equity_curve:
        months.setdefault((d.year, d.month), []).append(v)

    results = []
    prev_month_end = None
    for year, month in sorted(months):
        month_values = months[(year, month)]
        start_value = prev_month_end if prev_month_end is not None else month_values[0]
        end_value = month_values[-1]
        pct = (end_value - start_value) / start_value * 100
        results.append((year, month, pct))
        prev_month_end = end_value
    return results


def sma_crossover(short_window=20, long_window=50):
    """BUY when the short moving average crosses above the long one, SELL on the reverse cross."""
    def strategy(bars):
        if len(bars) < long_window + 1:
            return "HOLD"
        closes = [b.close for b in bars[-(long_window + 1):]]
        short_avg, long_avg = sma(closes, short_window), sma(closes, long_window)
        prev_short, prev_long = sma(closes[:-1], short_window), sma(closes[:-1], long_window)

        if prev_short <= prev_long and short_avg > long_avg:
            return "BUY"
        if prev_short >= prev_long and short_avg < long_avg:
            return "SELL"
        return "HOLD"
    return strategy


def rsi_strategy(window=14, oversold=30, overbought=70):
    """BUY when RSI recovers back above the oversold line, SELL when it drops back below the overbought line."""
    def strategy(bars):
        closes = [b.close for b in bars[-(window + 2):]]
        current, previous = rsi(closes, window), rsi(closes[:-1], window)
        if current is None or previous is None:
            return "HOLD"
        if previous <= oversold < current:
            return "BUY"
        if previous >= overbought > current:
            return "SELL"
        return "HOLD"
    return strategy


def macd_strategy(fast=12, slow=26, signal=9):
    """BUY when the MACD line crosses above its signal line, SELL on the reverse cross."""
    def strategy(bars):
        closes = [b.close for b in bars[-(slow + signal * 2 + 1):]]
        macd_value, signal_value = macd(closes, fast, slow, signal)
        prev_macd, prev_signal = macd(closes[:-1], fast, slow, signal)
        if macd_value is None or prev_macd is None:
            return "HOLD"
        if prev_macd <= prev_signal and macd_value > signal_value:
            return "BUY"
        if prev_macd >= prev_signal and macd_value < signal_value:
            return "SELL"
        return "HOLD"
    return strategy


def bollinger_bands_strategy(window=20, num_std=2):
    """BUY when price recovers back above the lower band, SELL when it drops back below the upper band."""
    def strategy(bars):
        closes = [b.close for b in bars[-(window + 1):]]
        lower, upper = bollinger_bands(closes, window, num_std)
        prev_lower, prev_upper = bollinger_bands(closes[:-1], window, num_std)
        if lower is None or prev_lower is None:
            return "HOLD"
        price, prev_price = closes[-1], closes[-2]
        if prev_price <= prev_lower and price > lower:
            return "BUY"
        if prev_price >= prev_upper and price < upper:
            return "SELL"
        return "HOLD"
    return strategy


def monthly_sma_strategy(window=10):
    """
    Monthly trend-following strategy: at the close of each month, compares
    that month's closing price to the simple moving average of the last
    `window` completed monthly closes. BUY if the month closed above the
    average, SELL if it closed below.

    Look-ahead note: a strategy only ever sees bars_so_far, so "today is the
    last trading day of the month" can't be known for certain in real time
    without seeing tomorrow's bar -- it can only be confirmed in hindsight,
    the day after, once the next bar turns out to be in a new month. This
    strategy signals as soon as that transition is confirmed, and the
    engine's usual one-day signal-to-execution lag then executes it on the
    *second* trading day of the new month rather than the first. That extra
    day is the cost of guaranteeing no look-ahead bias here.
    """
    lookback_days = (window + 2) * 23  # a little more than `window` months of trading days

    def strategy(bars):
        if len(bars) < 2:
            return "HOLD"
        # Only act on the day a new month is confirmed to have started.
        if (bars[-1].date.year, bars[-1].date.month) == (bars[-2].date.year, bars[-2].date.month):
            return "HOLD"

        recent = bars[-lookback_days:]
        month_end_closes = [
            recent[i].close
            for i in range(len(recent) - 1)
            if (recent[i].date.year, recent[i].date.month) != (recent[i + 1].date.year, recent[i + 1].date.month)
        ]
        if len(month_end_closes) < window:
            return "HOLD"

        latest_close = month_end_closes[-1]
        avg = sma(month_end_closes, window)
        if latest_close > avg:
            return "BUY"
        if latest_close < avg:
            return "SELL"
        return "HOLD"
    return strategy


def buy_and_hold():
    """BUY on the first day, then hold forever. Baseline strategy for comparison."""
    def strategy(bars):
        return "BUY" if len(bars) == 1 else "HOLD"
    return strategy


def print_result(symbol, label, result):
    start_value = result.equity_curve[0][1]
    end_value = result.equity_curve[-1][1]
    total_return = (end_value - start_value) / start_value * 100

    print(f"{symbol} — {label} ({result.equity_curve[0][0]} to {result.equity_curve[-1][0]})")
    print(f"  Starting value: ${start_value:,.2f}")
    print(f"  Ending value:   ${end_value:,.2f}")
    print(f"  Total return:   {total_return:.2f}%")
    print(f"  Trades made:    {len(result.trades)}")
    for t in result.trades[:10]:
        print(f"    {t.date}  {t.action:4}  {t.shares:5} sh @ ${t.price:.2f}  cash=${t.cash_after:,.2f}")
    if len(result.trades) > 10:
        print(f"    ... and {len(result.trades) - 10} more")
    print()


def plot_equity_curves(symbol, labeled_results, out_path):
    """Save a PNG chart overlaying each strategy's equity curve for one ticker."""
    plt.figure(figsize=(10, 6))
    for label, result in labeled_results:
        dates = [d for d, _ in result.equity_curve]
        values = [v for _, v in result.equity_curve]
        plt.plot(dates, values, label=label)

    plt.yscale("log")  # returns span orders of magnitude, so a linear axis hides everything but Buy & Hold
    plt.xlabel("Date")
    plt.ylabel("Portfolio Value ($, log scale)")
    plt.title(f"{symbol} — Equity Curve by Strategy")
    plt.legend()
    plt.tight_layout()
    plt.savefig(out_path)
    plt.close()


if __name__ == "__main__":
    symbol = sys.argv[1] if len(sys.argv) > 1 else "AAPL"

    labeled_results = [
        ("Buy & Hold", run_backtest(symbol, buy_and_hold())),
        ("SMA 20/50 Crossover", run_backtest(symbol, sma_crossover())),
        ("RSI 14 (30/70)", run_backtest(symbol, rsi_strategy())),
        ("MACD 12/26/9", run_backtest(symbol, macd_strategy())),
        ("Bollinger Bands 20 (2 std)", run_backtest(symbol, bollinger_bands_strategy())),
        ("Monthly SMA 10", run_backtest(symbol, monthly_sma_strategy())),
    ]

    for label, result in labeled_results:
        print_result(symbol, label, result)

    chart_path = f"{symbol}_equity_curve.png"
    plot_equity_curves(symbol, labeled_results, chart_path)
    print(f"Equity curve chart saved to {chart_path}")
