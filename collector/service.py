from __future__ import annotations

import asyncio
import os
import sqlite3
import time
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from collector.collector import DB_PATH, run_collector

def connect_readonly() -> sqlite3.Connection:
    if not DB_PATH.exists():
        raise HTTPException(status_code=503, detail="Collector database is not initialized yet.")
    db = sqlite3.connect(f"file:{DB_PATH.resolve()}?mode=ro", uri=True, timeout=3)
    db.row_factory = sqlite3.Row
    return db

@contextmanager
def read_db():
    db = connect_readonly()
    try:
        yield db
    finally:
        db.close()

@asynccontextmanager
async def lifespan(app: FastAPI):
    stop = asyncio.Event()
    task = asyncio.create_task(run_collector(stop), name="deriv-public-tick-collector")
    app.state.collector_task = task
    try:
        yield
    finally:
        stop.set()
        try:
            await asyncio.wait_for(task, timeout=15)
        except asyncio.TimeoutError:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

app = FastAPI(
    title="Deriv Intelligence Data Service",
    version="0.1.0",
    description="Read-only market-data collector and API. No account access and no order execution.",
    lifespan=lifespan,
)

origins = [value.strip() for value in os.getenv(
    "ALLOWED_ORIGINS",
    "https://deriv-intelligence-trading.vercel.app,https://deriv-intelligence-trading-albatroce.vercel.app,https://deriv-intelligence-trading-git-main-albatroce.vercel.app",
).split(",") if value.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET"],
    allow_headers=["Accept", "Content-Type"],
)

@app.get("/health")
def health() -> dict[str, Any]:
    with read_db() as db:
        row = db.execute("SELECT MAX(epoch) AS latest_epoch, COUNT(*) AS total_ticks FROM ticks").fetchone()
        events = db.execute(
            "SELECT at_ms,level,message FROM collector_events ORDER BY id DESC LIMIT 8"
        ).fetchall()
    now = int(time.time())
    latest = row["latest_epoch"]
    age = max(0, now - int(latest)) if latest is not None else None
    return {
        "service": "deriv-intelligence-data",
        "collector": "live" if age is not None and age <= 30 else "stale" if age is not None else "waiting",
        "last_tick_epoch": latest,
        "last_tick_age_seconds": age,
        "stored_ticks": row["total_ticks"],
        "recent_events": [dict(item) for item in events],
    }

@app.get("/markets")
def markets() -> dict[str, Any]:
    now = int(time.time())
    with connect_readonly() as db:
        rows = db.execute("""
            SELECT c.market_key,c.symbol,c.display_name,
                (SELECT quote FROM ticks t WHERE t.symbol=c.symbol ORDER BY epoch DESC LIMIT 1) AS last_quote,
                (SELECT epoch FROM ticks t WHERE t.symbol=c.symbol ORDER BY epoch DESC LIMIT 1) AS last_tick_epoch,
                (SELECT COUNT(*) FROM ticks t WHERE t.symbol=c.symbol) AS tick_count
            FROM catalog c ORDER BY c.market_key
        """).fetchall()
    items = []
    for row in rows:
        item = dict(row)
        epoch = item["last_tick_epoch"]
        age = max(0, now - int(epoch)) if epoch is not None else None
        item["tick_age_seconds"] = age
        item["state"] = "live" if age is not None and age <= 20 else "waiting"
        items.append(item)
    return {"count": len(items), "markets": items}

@app.get("/candles/{symbol}")
def candles(
    symbol: str,
    limit: int = Query(default=300, ge=1, le=5000),
    granularity: int = Query(default=60, ge=60, le=86400),
) -> dict[str, Any]:
    allowed_granularities = {60, 900, 3600, 14400, 86400}
    if granularity not in allowed_granularities:
        raise HTTPException(status_code=422, detail="Unsupported candle granularity.")
    now = int(time.time())
    minutes_per_candle = granularity // 60
    with connect_readonly() as db:
        known = db.execute("SELECT 1 FROM catalog WHERE symbol=? LIMIT 1", (symbol,)).fetchone()
        if known is None:
            raise HTTPException(status_code=404, detail="Unknown market symbol.")
        rows = db.execute("""
            WITH grouped AS (
                SELECT
                    (bucket_epoch / ?) * ? AS start_epoch,
                    MIN(bucket_epoch) AS first_epoch,
                    MAX(bucket_epoch) AS last_epoch,
                    COUNT(*) AS minute_count,
                    MAX(CAST(high AS REAL)) AS high,
                    MIN(CAST(low AS REAL)) AS low,
                    SUM(tick_count) AS tick_count
                FROM candles_m1
                WHERE symbol=? AND bucket_epoch+60<=?
                GROUP BY (bucket_epoch / ?)
                HAVING minute_count=? AND first_epoch=start_epoch
                    AND last_epoch=start_epoch+?-60
                    AND start_epoch+?<=?
                ORDER BY start_epoch DESC
                LIMIT ?
            )
            SELECT
                g.start_epoch AS bucket_epoch,
                (SELECT open FROM candles_m1 c WHERE c.symbol=? AND c.bucket_epoch=g.first_epoch) AS open,
                g.high AS high,
                g.low AS low,
                (SELECT close FROM candles_m1 c WHERE c.symbol=? AND c.bucket_epoch=g.last_epoch) AS close,
                g.tick_count AS tick_count
            FROM grouped g
            ORDER BY g.start_epoch ASC
        """, (
            granularity, granularity, symbol, now, granularity,
            minutes_per_candle, granularity, granularity, now, limit,
            symbol, symbol,
        )).fetchall()
    result = [dict(row) for row in rows]
    return {
        "symbol": symbol,
        "timeframe_seconds": granularity,
        "count": len(result),
        "candles": result,
        "complete_only": True,
        "note": "Higher timeframes are aggregated from complete M1 candles; intervals with missing minutes are excluded.",
    }
