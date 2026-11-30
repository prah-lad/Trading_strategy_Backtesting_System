\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE snapshot_prices (
    symbol text, date date, open numeric, high numeric, low numeric, close numeric,
    adjusted_close numeric, volume bigint, PRIMARY KEY (symbol,date)
) ON COMMIT DROP;
\copy snapshot_prices FROM 'data/prices.csv' WITH (FORMAT csv, HEADER true)
LOCK TABLE tickers, price_data IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM tickers) OR EXISTS (SELECT 1 FROM price_data) THEN
        RAISE EXCEPTION 'Use a fresh LedgerBT database for this snapshot.';
    END IF;
END $$;
INSERT INTO tickers (symbol) SELECT DISTINCT symbol FROM snapshot_prices ORDER BY symbol;
INSERT INTO price_data (ticker_id,date,open,high,low,close,adjusted_close,volume)
SELECT t.id,s.date,s.open,s.high,s.low,s.close,s.adjusted_close,s.volume
FROM snapshot_prices s JOIN tickers t ON t.symbol=s.symbol;
COMMIT;
