from datetime import date
from decimal import Decimal
from types import SimpleNamespace

from app.backtest import (
    Trade,
    annual_returns,
    bollinger_bands,
    cagr,
    ema,
    macd,
    max_drawdown,
    monthly_returns,
    monthly_sma_strategy,
    rsi,
    sharpe_ratio,
    sma,
    stdev,
    win_rate,
)


def dec_range(*values):
    return [Decimal(v) for v in values]


def equity_curve(*values):
    # day numbers 1..N stand in for dates, since max_drawdown doesn't care about the date type
    return list(enumerate(dec_range(*values), start=1))


def dated_equity_curve(*day_value_pairs):
    # [(date(...), value), ...] for the functions that actually care about real calendar dates.
    return [(d, Decimal(v)) for d, v in day_value_pairs]


def test_sma_basic_average():
    assert sma(dec_range(2, 4, 6, 8, 10), window=5) == Decimal(6)


def test_sma_uses_only_last_window_closes():
    # window=3 should ignore the first three values and average only [4, 5, 6]
    assert sma(dec_range(1, 2, 3, 4, 5, 6), window=3) == Decimal(5)


def test_rsi_insufficient_history_returns_none():
    assert rsi(dec_range(1, 2, 3), window=14) is None


def test_rsi_all_gains_is_100():
    # 15 closes, 14 straight +1 moves: no losses at all.
    closes = dec_range(*range(100, 115))
    assert rsi(closes, window=14) == Decimal(100)


def test_rsi_all_losses_is_0():
    # 15 closes, 14 straight -1 moves: no gains at all.
    closes = dec_range(*range(114, 99, -1))
    assert rsi(closes, window=14) == Decimal(0)


def test_rsi_equal_gains_and_losses_is_50():
    # 7 up-moves of +1 followed by 7 down-moves of -1: avg_gain == avg_loss == 0.5.
    closes = dec_range(100, 101, 102, 103, 104, 105, 106, 107, 106, 105, 104, 103, 102, 101, 100)
    assert rsi(closes, window=14) == Decimal(50)


def test_rsi_flat_prices_is_50():
    # No price movement at all: avg_gain == avg_loss == 0, defined here as neutral (50).
    closes = dec_range(*([100] * 15))
    assert rsi(closes, window=14) == Decimal(50)


def test_max_drawdown_never_drops_below_peak():
    # Monotonically increasing, so the portfolio is always at a new high: no drawdown.
    max_dd, curve = max_drawdown(equity_curve(100, 110, 120))
    assert max_dd == Decimal(0)
    assert [dd for _, dd in curve] == [Decimal(0), Decimal(0), Decimal(0)]


def test_max_drawdown_simple_drop_and_recovery():
    # Peak of 100, drops to 50 (-50%), then recovers back to 100.
    max_dd, curve = max_drawdown(equity_curve(100, 50, 100))
    assert max_dd == Decimal(-50)
    assert [dd for _, dd in curve] == [Decimal(0), Decimal(-50), Decimal(0)]


def test_max_drawdown_uses_the_running_peak_not_the_starting_value():
    # Peak moves to 200 before the drop, so the drawdown is measured from 200, not 100.
    max_dd, curve = max_drawdown(equity_curve(100, 200, 100))
    assert max_dd == Decimal(-50)
    assert [dd for _, dd in curve] == [Decimal(0), Decimal(0), Decimal(-50)]


def test_ema_seeds_with_sma_then_steps_forward():
    # seed = sma(10, 12, 14) = 12; multiplier = 2 / (3 + 1) = 0.5
    # next value = (16 - 12) * 0.5 + 12 = 14
    assert ema(dec_range(10, 12, 14, 16), window=3) == Decimal(14)


def test_ema_insufficient_history_returns_none():
    assert ema(dec_range(1, 2), window=3) is None


def test_macd_flat_prices_is_zero():
    # No price movement at all, so the fast and slow EMAs are identical: macd and signal are both 0.
    closes = dec_range(*([100] * 40))
    macd_value, signal_value = macd(closes, fast=3, slow=6, signal=3)
    assert macd_value == Decimal(0)
    assert signal_value == Decimal(0)


def test_macd_insufficient_history_returns_none():
    macd_value, signal_value = macd(dec_range(*([100] * 10)), fast=3, slow=6, signal=3)
    assert macd_value is None
    assert signal_value is None


def test_stdev_classic_example():
    # Textbook population-stdev example: mean 5, variance 4, stdev 2.
    assert stdev(dec_range(2, 4, 4, 4, 5, 5, 7, 9), window=8) == Decimal(2)


def test_bollinger_bands_width():
    # Same series as above: middle (sma) = 5, stdev = 2, so bands are 5 +/- 2*2.
    closes = dec_range(2, 4, 4, 4, 5, 5, 7, 9)
    lower, upper = bollinger_bands(closes, window=8, num_std=2)
    assert lower == Decimal(1)
    assert upper == Decimal(9)


def test_bollinger_bands_insufficient_history_returns_none():
    lower, upper = bollinger_bands(dec_range(1, 2, 3), window=8)
    assert lower is None
    assert upper is None


def test_cagr_two_years_exact():
    # 10,000 -> 14,400 over exactly 2 non-leap years (730 days) is 20% compounded
    # annually, since 1.44 is 1.2 squared. (2021 and 2022 are both non-leap years.)
    curve = dated_equity_curve((date(2021, 1, 1), 10000), (date(2023, 1, 1), 14400))
    assert round(cagr(curve), 2) == Decimal("20.00")


def test_cagr_zero_elapsed_time_is_zero():
    curve = dated_equity_curve((date(2020, 1, 1), 10000), (date(2020, 1, 1), 12000))
    assert cagr(curve) == Decimal(0)


def test_sharpe_ratio_zero_volatility_is_zero():
    # Same +10% every day: no volatility to divide by, defined here as 0 rather than undefined.
    curve = equity_curve(100, 110, 121)
    assert sharpe_ratio(curve) == Decimal(0)


def test_sharpe_ratio_known_mean_and_stdev():
    # Daily returns of +20% then 0%: mean 0.1, stdev 0.1, so mean/stdev is exactly 1
    # and the result is exactly the annualization factor.
    curve = dated_equity_curve((date(2020, 1, 1), 100), (date(2020, 1, 2), 120), (date(2020, 1, 3), 120))
    assert sharpe_ratio(curve) == Decimal(252).sqrt()


def test_win_rate_mix_of_wins_and_losses():
    trades = [
        Trade(date(2020, 1, 1), "BUY", 1, Decimal(100), Decimal(0)),
        Trade(date(2020, 1, 2), "SELL", 1, Decimal(110), Decimal(0)),  # win
        Trade(date(2020, 1, 3), "BUY", 1, Decimal(100), Decimal(0)),
        Trade(date(2020, 1, 4), "SELL", 1, Decimal(90), Decimal(0)),  # loss
        Trade(date(2020, 1, 5), "BUY", 1, Decimal(50), Decimal(0)),  # no matching sell yet
    ]
    assert win_rate(trades) == Decimal(50)


def test_win_rate_no_completed_round_trips_is_none():
    trades = [Trade(date(2020, 1, 1), "BUY", 1, Decimal(100), Decimal(0))]
    assert win_rate(trades) is None


def test_annual_returns_carries_prior_year_end_forward():
    curve = dated_equity_curve(
        (date(2020, 1, 1), 100),
        (date(2020, 12, 31), 110),
        (date(2021, 1, 1), 110),
        (date(2021, 12, 31), 121),
    )
    assert annual_returns(curve) == [(2020, Decimal(10)), (2021, Decimal(10))]


def test_monthly_returns_carries_prior_month_end_forward():
    curve = dated_equity_curve(
        (date(2020, 1, 1), 100),
        (date(2020, 1, 31), 110),
        (date(2020, 2, 1), 110),
        (date(2020, 2, 29), 121),
    )
    assert monthly_returns(curve) == [(2020, 1, Decimal(10)), (2020, 2, Decimal(10))]


def bar(year, month, day, close):
    return SimpleNamespace(date=date(year, month, day), close=Decimal(close))


def test_monthly_sma_strategy_only_signals_on_the_day_a_new_month_is_confirmed():
    strategy = monthly_sma_strategy(window=2)
    bars = [
        bar(2024, 1, 1, 10), bar(2024, 1, 2, 10), bar(2024, 1, 3, 10),  # January closes at 10
        bar(2024, 2, 1, 10), bar(2024, 2, 2, 10), bar(2024, 2, 3, 12),  # February closes at 12
    ]
    # Still January or February mid-month: no completed-month transition yet, or not enough history.
    assert strategy(bars[:2]) == "HOLD"
    assert strategy(bars[:5]) == "HOLD"


def test_monthly_sma_strategy_buys_when_the_closed_month_beats_its_average():
    strategy = monthly_sma_strategy(window=2)
    bars = [
        bar(2024, 1, 1, 10), bar(2024, 1, 2, 10), bar(2024, 1, 3, 10),  # January closes at 10
        bar(2024, 2, 1, 10), bar(2024, 2, 2, 10), bar(2024, 2, 3, 12),  # February closes at 12
        bar(2024, 3, 1, 20),  # first day of March confirms February just ended
    ]
    # SMA(2) of [Jan=10, Feb=12] is 11; February's own close (12) is above that.
    assert strategy(bars) == "BUY"


def test_monthly_sma_strategy_sells_when_the_closed_month_trails_its_average():
    strategy = monthly_sma_strategy(window=2)
    bars = [
        bar(2024, 1, 1, 10), bar(2024, 1, 2, 10), bar(2024, 1, 3, 10),  # January closes at 10
        bar(2024, 2, 1, 10), bar(2024, 2, 2, 10), bar(2024, 2, 3, 12),  # February closes at 12
        bar(2024, 3, 1, 20), bar(2024, 3, 2, 5),                        # March closes at 5
        bar(2024, 4, 1, 1),  # first day of April confirms March just ended
    ]
    # SMA(2) of [Feb=12, Mar=5] is 8.5; March's own close (5) is below that.
    assert strategy(bars) == "SELL"
