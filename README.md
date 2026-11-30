# LedgerBT

Trading strategy backtesting platform for CSCI 4890 at Youngstown State University.

LedgerBT runs daily backtests against prices cached in PostgreSQL. Select a ticker, date range, starting capital, and strategy to inspect the equity curve, drawdown, and trade history. Compare Strategies overlays several strategies on one ticker. Compare Stocks runs one strategy on multiple tickers over a shared trading period.

## Run locally

Install Python 3.14, Node.js with npm, and PostgreSQL with the psql client. Create a database called `ledgerbt` using a PostgreSQL role that can create tables. In `backend/.env`, set `DATABASE_URL` to your local connection string, for example `postgresql://YOUR_USER@localhost/ledgerbt`.

From the repository root, prepare the Python environment and database tables.

```sh
cd backend
python3 -m venv venv
source venv/bin/activate
python -m pip install -r requirements.txt
python -c "import app.main"
```

For a first run, fetch daily history for two stocks and start the backend.

```sh
python -m app.ingest AAPL MSFT
python -m uvicorn app.main:app --reload
```

To use the professor review snapshot instead, place its `prices.csv` in `data/`. After creating the tables and before fetching prices, run the following command from the repository root against the same fresh database.

```sh
psql -X -h localhost -U YOUR_USER -d ledgerbt -f data/load_prices.sql
```

In a second terminal, start the frontend from the repository root.

```sh
cd frontend
npm ci
npm run dev
```

Open [the local dashboard](http://localhost:3000). For an example comparison, choose AAPL, January 1, 2020 through November 20, 2025, and $10,000 starting capital. Select Buy & Hold and RSI, then run the comparison.

## Price data

The importer requests adjusted daily prices from Yahoo Finance through yfinance. It skips the current calendar day and caches earlier sessions for later backtests. The review snapshot contains 195,995 price records across 21 tickers. Its per-ticker date ranges and row counts are in [the coverage summary](data/coverage.csv).

## Verification

Run `python -m pytest tests -q` from the backend folder with its virtual environment active. In the frontend folder, run `npm run lint` and `npm run build`.
