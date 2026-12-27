from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import signal
import sqlite3
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

WS_URL = os.getenv("DERIV_WS_URL", "wss://api.derivws.com/trading/v1/options/ws/public")
DB_PATH = Path(os.getenv("DERIV_DB_PATH", "data/deriv_ticks.sqlite3"))
PING_SECONDS = int(os.getenv("DERIV_APP_PING_SECONDS", "30"))
MAX_BACKOFF_SECONDS = 60
TICK_RETENTION_DAYS = max(7, int(os.getenv("DERIV_TICK_RETENTION_DAYS", "30")))
RETENTION_INTERVAL_SECONDS = 6 * 60 * 60
LOG = logging.getLogger("deriv-collector")

@dataclass(frozen=True)
class Target:
    key: str
    aliases: tuple[str, ...]

TARGETS = (
    Target("volatility-10", ("Volatility 10 Index",)),
    Target("volatility-25", ("Volatility 25 Index",)),
    Target("volatility-50", ("Volatility 50 Index",)),
    Target("volatility-75", ("Volatility 75 Index",)),
    Target("volatility-100", ("Volatility 100 Index",)),
    Target("volatility-10-1s", ("Volatility 10 (1s) Index", "Volatility 10 (1s)")),
    Target("volatility-25-1s", ("Volatility 25 (1s) Index", "Volatility 25 (1s)")),
    Target("volatility-50-1s", ("Volatility 50 (1s) Index", "Volatility 50 (1s)")),
    Target("volatility-75-1s", ("Volatility 75 (1s) Index", "Volatility 75 (1s)")),
    Target("volatility-100-1s", ("Volatility 100 (1s) Index", "Volatility 100 (1s)")),
    Target("boom-300", ("Boom 300 Index", "Boom 300")),
    Target("boom-500", ("Boom 500 Index", "Boom 500")),
    Target("boom-600", ("Boom 600 Index", "Boom 600")),
    Target("boom-900", ("Boom 900 Index", "Boom 900")),
    Target("crash-300", ("Crash 300 Index", "Crash 300")),
    Target("crash-500", ("Crash 500 Index", "Crash 500")),
    Target("crash-600", ("Crash 600 Index", "Crash 600")),
    Target("crash-900", ("Crash 900 Index", "Crash 900")),
    Target("step-index", ("Step Index 100", "Step Index")),
    Target("range-break", ("Range Break 100", "Range Break 100 Index")),
)

def normalize(value: Any) -> str:
    return "".join(ch.lower() for ch in str(value or "") if ch.isalnum()).removesuffix("index")

def resolve_symbols(active_symbols: list[dict[str, Any]]) -> dict[str, str]:
    """Resolve only exact normalized display-name aliases; never invent Deriv codes."""
    resolved: dict[str, str] = {}
    for target in TARGETS:
        aliases = {normalize(alias) for alias in target.aliases}
        matches = {
            str(item.get("underlying_symbol") or item.get("symbol") or "")
            for item in active_symbols
            if normalize(item.get("underlying_symbol_name") or item.get("display_name")) in aliases
            and (item.get("underlying_symbol") or item.get("symbol"))
        }
        if len(matches) == 1:
            resolved[target.key] = matches.pop()
        elif len(matches) > 1:
            LOG.warning("Ambiguous catalogue match for %s: %s", target.key, sorted(matches))
    return resolved

class TickStore:
    def __init__(self, path: Path = DB_PATH):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=NORMAL")
        self.db.execute("PRAGMA busy_timeout=5000")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS ticks (
                symbol TEXT NOT NULL,
                epoch INTEGER NOT NULL,
                quote TEXT NOT NULL,
                received_at_ms INTEGER NOT NULL,
                PRIMARY KEY(symbol, epoch, quote)
            );
            CREATE INDEX IF NOT EXISTS idx_ticks_symbol_epoch ON ticks(symbol, epoch);
            CREATE TABLE IF NOT EXISTS candles_m1 (
                symbol TEXT NOT NULL,
                bucket_epoch INTEGER NOT NULL,
                open_epoch INTEGER NOT NULL,
                close_epoch INTEGER NOT NULL,
                open TEXT NOT NULL,
                high TEXT NOT NULL,
                low TEXT NOT NULL,
                close TEXT NOT NULL,
                tick_count INTEGER NOT NULL,
                PRIMARY KEY(symbol, bucket_epoch)
            );
            CREATE INDEX IF NOT EXISTS idx_candles_symbol_bucket ON candles_m1(symbol, bucket_epoch);
            CREATE TABLE IF NOT EXISTS catalog (
                market_key TEXT PRIMARY KEY,
                symbol TEXT NOT NULL,
                display_name TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS collector_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                at_ms INTEGER NOT NULL,
                level TEXT NOT NULL,
                message TEXT NOT NULL
            );
        """)
        self.db.commit()

    def save_catalog(self, resolved: dict[str, str], active_symbols: list[dict[str, Any]]) -> None:
        now = int(time.time())
        by_symbol = {str(x.get("underlying_symbol") or x.get("symbol") or ""): str(x.get("underlying_symbol_name") or x.get("display_name") or "") for x in active_symbols}
        self.db.executemany(
            "INSERT INTO catalog(market_key,symbol,display_name,updated_at) VALUES(?,?,?,?) "
            "ON CONFLICT(market_key) DO UPDATE SET symbol=excluded.symbol, display_name=excluded.display_name, updated_at=excluded.updated_at",
            [(key, symbol, by_symbol.get(symbol, key), now) for key, symbol in resolved.items()],
        )
        self.db.commit()

    def save_tick(self, tick: dict[str, Any]) -> bool:
        symbol = str(tick.get("symbol") or "")
        quote = tick.get("quote")
        epoch = tick.get("epoch")
        if not symbol or quote is None or epoch is None:
            return False
        try:
            if isinstance(quote, bool) or isinstance(epoch, bool):
                return False
            quote_text = str(quote)
            quote_value = float(quote_text)
            epoch_value = float(epoch)
            if not math.isfinite(quote_value) or quote_value <= 0:
                return False
            if not math.isfinite(epoch_value) or not epoch_value.is_integer() or epoch_value <= 0:
                return False
            epoch_int = int(epoch_value)
        except (TypeError, ValueError, OverflowError):
            return False
        cursor = self.db.execute(
            "INSERT OR IGNORE INTO ticks(symbol,epoch,quote,received_at_ms) VALUES(?,?,?,?)",
            (symbol, epoch_int, quote_text, int(time.time() * 1000)),
        )
        inserted = cursor.rowcount == 1
        if inserted:
            bucket = (epoch_int // 60) * 60
            self.db.execute(
                """
                INSERT INTO candles_m1(
                    symbol,bucket_epoch,open_epoch,close_epoch,open,high,low,close,tick_count
                ) VALUES(?,?,?,?,?,?,?,?,1)
                ON CONFLICT(symbol,bucket_epoch) DO UPDATE SET
                    open=CASE WHEN excluded.open_epoch < candles_m1.open_epoch THEN excluded.open ELSE candles_m1.open END,
                    open_epoch=MIN(candles_m1.open_epoch, excluded.open_epoch),
                    high=MAX(CAST(candles_m1.high AS REAL), CAST(excluded.high AS REAL)),
                    low=MIN(CAST(candles_m1.low AS REAL), CAST(excluded.low AS REAL)),
                    close=CASE WHEN excluded.close_epoch > candles_m1.close_epoch THEN excluded.close ELSE candles_m1.close END,
                    close_epoch=MAX(candles_m1.close_epoch, excluded.close_epoch),
                    tick_count=candles_m1.tick_count+1
                """,
                (symbol, bucket, epoch_int, epoch_int, quote_text, quote_text, quote_text, quote_text),
            )
        self.db.commit()
        return inserted

    def save_historical_candles(self, symbol: str, candles: list[dict[str, Any]]) -> int:
        """Persist validated, fully closed M1 candles received from Deriv history."""
        if not symbol or not isinstance(candles, list):
            return 0
        now = int(time.time())
        saved = 0
        for candle in candles:
            try:
                raw_epoch = candle.get("epoch")
                if isinstance(raw_epoch, bool):
                    continue
                epoch_value = float(raw_epoch)
                if not math.isfinite(epoch_value) or not epoch_value.is_integer():
                    continue
                epoch = int(epoch_value)
                values = [float(candle.get(key)) for key in ("open", "high", "low", "close")]
                open_price, high, low, close = values
                if epoch <= 0 or epoch % 60 != 0 or epoch + 60 > now:
                    continue
                if not all(math.isfinite(value) and value > 0 for value in values):
                    continue
                if high < max(open_price, close, low) or low > min(open_price, close, high):
                    continue
            except (TypeError, ValueError, OverflowError):
                continue
            self.db.execute(
                """
                INSERT INTO candles_m1(
                    symbol,bucket_epoch,open_epoch,close_epoch,open,high,low,close,tick_count
                ) VALUES(?,?,?,?,?,?,?,?,0)
                ON CONFLICT(symbol,bucket_epoch) DO UPDATE SET
                    open=excluded.open,
                    high=MAX(CAST(candles_m1.high AS REAL), CAST(excluded.high AS REAL)),
                    low=MIN(CAST(candles_m1.low AS REAL), CAST(excluded.low AS REAL)),
                    close=excluded.close,
                    open_epoch=excluded.open_epoch,
                    close_epoch=excluded.close_epoch
                """,
                (symbol, epoch, epoch, epoch + 59, str(candle["open"]), str(candle["high"]),
                 str(candle["low"]), str(candle["close"])),
            )
            saved += 1
        if saved:
            self.db.commit()
        return saved

    def prune_old_ticks(self, before_epoch: int) -> int:
        """Bound raw tick and event storage while preserving aggregated M1 candles."""
        cursor = self.db.execute("DELETE FROM ticks WHERE epoch < ?", (before_epoch,))
        removed = cursor.rowcount
        self.db.execute("DELETE FROM collector_events WHERE at_ms < ?", (before_epoch * 1000,))
        self.db.commit()
        return removed

    def event(self, level: str, message: str) -> None:
        self.db.execute(
            "INSERT INTO collector_events(at_ms,level,message) VALUES(?,?,?)",
            (int(time.time() * 1000), level, message[:1000]),
        )
        self.db.commit()

    def close(self) -> None:
        self.db.close()

async def application_heartbeat(ws: Any) -> None:
    while True:
        await asyncio.sleep(PING_SECONDS)
        await ws.send(json.dumps({"ping": 1}))

async def retention_maintenance(store: TickStore, stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), timeout=RETENTION_INTERVAL_SECONDS)
        except asyncio.TimeoutError:
            cutoff = int(time.time()) - TICK_RETENTION_DAYS * 86400
            removed = store.prune_old_ticks(cutoff)
            LOG.info("Retention cleanup removed %d raw ticks older than %d days", removed, TICK_RETENTION_DAYS)


async def request_next_backfill(
    ws: Any,
    queue: list[str],
    pending: dict[int, str],
    request_id: list[int],
) -> None:
    if not queue:
        return
    symbol = queue.pop(0)
    request_id[0] += 1
    req_id = request_id[0]
    pending[req_id] = symbol
    await ws.send(json.dumps({
        "ticks_history": symbol,
        "end": "latest",
        "count": 5000,
        "style": "candles",
        "granularity": 60,
        "req_id": req_id,
    }))


async def run_collector(stop: asyncio.Event) -> None:
    store = TickStore()
    cutoff = int(time.time()) - TICK_RETENTION_DAYS * 86400
    store.prune_old_ticks(cutoff)
    maintenance = asyncio.create_task(retention_maintenance(store, stop), name="deriv-retention-maintenance")
    attempt = 0
    try:
        while not stop.is_set():
            heartbeat: asyncio.Task | None = None
            try:
                LOG.info("Connecting to Deriv public market-data WebSocket")
                async with connect(
                    WS_URL,
                    open_timeout=20,
                    close_timeout=10,
                    ping_interval=20,
                    ping_timeout=20,
                    max_size=2**20,
                ) as ws:
                    attempt = 0
                    store.event("INFO", "WebSocket connected")
                    await ws.send(json.dumps({"active_symbols": "brief", "req_id": 1}))
                    heartbeat = asyncio.create_task(application_heartbeat(ws))
                    backfill_queue: list[str] = []
                    backfill_pending: dict[int, str] = {}
                    backfill_request_id = [1000]
                    async for raw in ws:
                        if stop.is_set():
                            break
                        try:
                            message = json.loads(raw)
                        except (TypeError, json.JSONDecodeError):
                            store.event("WARNING", "Ignored malformed JSON frame")
                            continue
                        if message.get("error"):
                            error = message["error"]
                            req_id = message.get("req_id") or (message.get("echo_req") or {}).get("req_id")
                            if isinstance(req_id, int) and req_id in backfill_pending:
                                symbol = backfill_pending.pop(req_id)
                                store.event("WARNING", f"Historical backfill failed for {symbol}: {error.get('message', 'unknown error')}")
                                await request_next_backfill(ws, backfill_queue, backfill_pending, backfill_request_id)
                            else:
                                store.event("ERROR", f"Deriv API error: {error.get('message', 'unknown error')}")
                            LOG.warning("Deriv API error: %s", error)
                            continue
                        if message.get("msg_type") == "active_symbols":
                            active = message.get("active_symbols") or []
                            resolved = resolve_symbols(active)
                            store.save_catalog(resolved, active)
                            missing = [t.key for t in TARGETS if t.key not in resolved]
                            store.event("INFO", f"Catalogue resolved {len(resolved)}/{len(TARGETS)}; missing={','.join(missing)}")
                            LOG.info("Catalogue: %d/%d targets resolved", len(resolved), len(TARGETS))
                            if resolved:
                                await ws.send(json.dumps({
                                    "ticks": list(resolved.values()),
                                    "subscribe": 1,
                                    "req_id": 2,
                                }))
                                backfill_queue = list(dict.fromkeys(resolved.values()))
                                await request_next_backfill(ws, backfill_queue, backfill_pending, backfill_request_id)
                            continue
                        if message.get("msg_type") == "candles":
                            req_id = message.get("req_id") or message.get("echo_req", {}).get("req_id")
                            if isinstance(req_id, int) and req_id in backfill_pending:
                                symbol = backfill_pending.pop(req_id)
                                saved = store.save_historical_candles(symbol, message.get("candles") or [])
                                store.event("INFO", f"Historical backfill {symbol}: {saved} complete M1 candles saved")
                                await request_next_backfill(ws, backfill_queue, backfill_pending, backfill_request_id)
                            continue
                        if message.get("msg_type") == "tick":
                            tick = message.get("tick") or {}
                            if store.save_tick(tick):
                                LOG.debug("Stored tick %s @ %s", tick.get("symbol"), tick.get("epoch"))
                if not stop.is_set():
                    raise RuntimeError("Deriv WebSocket closed")
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                attempt += 1
                delay = min(2 ** min(attempt, 6), MAX_BACKOFF_SECONDS)
                store.event("WARNING", f"Connection interrupted; retry in {delay}s: {type(exc).__name__}")
                LOG.warning("Collector disconnected (%s); retrying in %ss", type(exc).__name__, delay)
                try:
                    await asyncio.wait_for(stop.wait(), timeout=delay)
                except asyncio.TimeoutError:
                    pass
            finally:
                if heartbeat:
                    heartbeat.cancel()
                    await asyncio.gather(heartbeat, return_exceptions=True)
    finally:
        maintenance.cancel()
        await asyncio.gather(maintenance, return_exceptions=True)
        store.event("INFO", "Collector stopped")
        store.close()

async def main() -> None:
    logging.basicConfig(
        level=os.getenv("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:
            pass
    await run_collector(stop)

if __name__ == "__main__":
    asyncio.run(main())
