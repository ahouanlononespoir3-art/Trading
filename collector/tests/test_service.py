import tempfile
import time
import unittest
from pathlib import Path

from fastapi import HTTPException

from collector import service
from collector.collector import TickStore


class CollectorServiceTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_db_path = service.DB_PATH
        service.DB_PATH = Path(self.temp_dir.name) / "service.sqlite3"
        self.store = TickStore(service.DB_PATH)
        self.store.save_catalog(
            {"volatility-10": "R_10"},
            [{"underlying_symbol": "R_10", "underlying_symbol_name": "Volatility 10 Index"}],
        )

    def tearDown(self):
        self.store.close()
        service.DB_PATH = self.original_db_path
        self.temp_dir.cleanup()

    def test_health_reports_live_collector_after_recent_tick(self):
        self.store.save_tick({
            "symbol": "R_10",
            "epoch": int(time.time()),
            "quote": "123.45",
        })
        result = service.health()
        self.assertEqual(result["service"], "deriv-intelligence-data")
        self.assertEqual(result["collector"], "live")
        self.assertEqual(result["stored_ticks"], 1)
        self.assertLessEqual(result["last_tick_age_seconds"], 30)

    def test_markets_returns_catalogue_and_live_quote(self):
        self.store.save_tick({
            "symbol": "R_10",
            "epoch": int(time.time()),
            "quote": "123.45",
        })
        result = service.markets()
        self.assertEqual(result["count"], 1)
        self.assertEqual(result["markets"][0]["market_key"], "volatility-10")
        self.assertEqual(result["markets"][0]["last_quote"], "123.45")
        self.assertEqual(result["markets"][0]["state"], "live")

    def test_candles_returns_only_fully_closed_m1_buckets(self):
        now = int(time.time())
        current_bucket = (now // 60) * 60
        closed_bucket = current_bucket - 120
        self.store.save_tick({"symbol": "R_10", "epoch": closed_bucket + 5, "quote": "100"})
        self.store.save_tick({"symbol": "R_10", "epoch": closed_bucket + 25, "quote": "105"})
        self.store.save_tick({"symbol": "R_10", "epoch": current_bucket + 1, "quote": "110"})

        result = service.candles("R_10", limit=10)
        self.assertEqual(result["count"], 1)
        self.assertEqual(result["candles"][0]["bucket_epoch"], closed_bucket)
        self.assertEqual(result["candles"][0]["open"], "100")
        self.assertEqual(result["candles"][0]["high"], "105.0")
        self.assertEqual(result["candles"][0]["low"], "100.0")
        self.assertEqual(result["candles"][0]["close"], "105")

    def test_unknown_market_is_not_exposed(self):
        with self.assertRaises(HTTPException) as context:
            service.candles("UNKNOWN", limit=10)
        self.assertEqual(context.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
