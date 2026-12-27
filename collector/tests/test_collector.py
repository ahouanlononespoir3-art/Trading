import tempfile
import unittest
from pathlib import Path

from collector.collector import TickStore, normalize, resolve_symbols

class CollectorTests(unittest.TestCase):
    def test_normalize_ignores_spacing_punctuation_and_index_suffix(self):
        self.assertEqual(normalize("Volatility 10 (1s) Index"), "volatility101s")

    def test_symbol_resolution_uses_catalogue_codes_only(self):
        active = [
            {"underlying_symbol": "R_10", "underlying_symbol_name": "Volatility 10 Index"},
            {"underlying_symbol": "1HZ10V", "underlying_symbol_name": "Volatility 10 (1s) Index"},
            {"underlying_symbol": "stpRNG", "underlying_symbol_name": "Step Index 100"},
            {"underlying_symbol": "stpRNG2", "underlying_symbol_name": "Step Index 200"},
            {"underlying_symbol": "RB100", "underlying_symbol_name": "Range Break 100 Index"},
            {"underlying_symbol": "RB200", "underlying_symbol_name": "Range Break 200 Index"},
        ]
        self.assertEqual(resolve_symbols(active), {
            "volatility-10": "R_10",
            "volatility-10-1s": "1HZ10V",
            "step-index": "stpRNG",
            "range-break": "RB100",
        })

    def test_ambiguous_catalogue_match_is_not_guessed(self):
        active = [
            {"underlying_symbol": "RB100", "underlying_symbol_name": "Range Break"},
            {"underlying_symbol": "RB200", "underlying_symbol_name": "Range Break"},
        ]
        self.assertNotIn("range-break", resolve_symbols(active))

    def test_step_index_100_is_selected_without_confusing_other_step_variants(self):
        active = [
            {"underlying_symbol": "stpRNG", "underlying_symbol_name": "Step Index 100"},
            {"underlying_symbol": "stpRNG2", "underlying_symbol_name": "Step Index 200"},
            {"underlying_symbol": "stpRNG3", "underlying_symbol_name": "Step Index 300"},
        ]
        self.assertEqual(resolve_symbols(active).get("step-index"), "stpRNG")

    def test_range_break_100_is_selected_without_ambiguity(self):
        active = [
            {"underlying_symbol": "RB100", "underlying_symbol_name": "Range Break 100 Index"},
            {"underlying_symbol": "RB200", "underlying_symbol_name": "Range Break 200 Index"},
        ]
        self.assertEqual(resolve_symbols(active).get("range-break"), "RB100")

    def test_tick_store_deduplicates_and_rejects_invalid_quotes(self):
        with tempfile.TemporaryDirectory() as directory:
            store = TickStore(Path(directory) / "ticks.sqlite3")
            tick = {"symbol": "R_10", "epoch": 100, "quote": "123.45"}
            self.assertTrue(store.save_tick(tick))
            self.assertFalse(store.save_tick(tick))
            self.assertFalse(store.save_tick({"symbol": "R_10", "epoch": 101, "quote": "0"}))
            self.assertFalse(store.save_tick({"symbol": "R_10", "epoch": 102, "quote": "NaN"}))
            self.assertFalse(store.save_tick({"symbol": "R_10", "epoch": 103, "quote": "Infinity"}))
            self.assertFalse(store.save_tick({"symbol": "R_10", "epoch": 104.5, "quote": "123.45"}))
            self.assertFalse(store.save_tick({"symbol": "R_10", "epoch": "Infinity", "quote": "123.45"}))
            count = store.db.execute("SELECT COUNT(*) FROM ticks").fetchone()[0]
            self.assertEqual(count, 1)
            store.close()

    def test_historical_backfill_persists_only_valid_closed_m1_candles(self):
        with tempfile.TemporaryDirectory() as directory:
            store = TickStore(Path(directory) / "ticks.sqlite3")
            now = int(__import__("time").time())
            closed_epoch = ((now // 60) - 2) * 60
            saved = store.save_historical_candles("R_10", [
                {"epoch": closed_epoch, "open": "100", "high": "105", "low": "99", "close": "103"},
                {"epoch": closed_epoch + 60, "open": "103", "high": "108", "low": "102", "close": "107"},
                {"epoch": closed_epoch + 120, "open": "107", "high": "109", "low": "106", "close": "108"},
                {"epoch": closed_epoch + 180, "open": "100", "high": "99", "low": "101", "close": "102"},
            ])
            self.assertEqual(saved, 2)
            rows = store.db.execute(
                "SELECT bucket_epoch,open,high,low,close FROM candles_m1 WHERE symbol=? ORDER BY bucket_epoch",
                ("R_10",),
            ).fetchall()
            self.assertEqual(len(rows), 2)
            self.assertEqual(rows[0], (closed_epoch, "100", "105", "99", "103"))
            self.assertEqual(rows[1], (closed_epoch + 60, "103", "108", "102", "107"))
            store.close()

    def test_retention_prunes_raw_ticks_but_preserves_aggregated_candles(self):
        with tempfile.TemporaryDirectory() as directory:
            store = TickStore(Path(directory) / "ticks.sqlite3")
            store.save_tick({"symbol": "R_10", "epoch": 100, "quote": "100"})
            store.save_tick({"symbol": "R_10", "epoch": 200, "quote": "105"})
            removed = store.prune_old_ticks(150)
            self.assertEqual(removed, 1)
            self.assertEqual(store.db.execute("SELECT COUNT(*) FROM ticks").fetchone()[0], 1)
            self.assertEqual(store.db.execute("SELECT COUNT(*) FROM candles_m1").fetchone()[0], 2)
            store.close()

    def test_m1_candles_are_correct_with_out_of_order_ticks(self):
        with tempfile.TemporaryDirectory() as directory:
            store = TickStore(Path(directory) / "ticks.sqlite3")
            store.save_tick({"symbol": "R_10", "epoch": 110, "quote": "105"})
            store.save_tick({"symbol": "R_10", "epoch": 101, "quote": "100"})
            store.save_tick({"symbol": "R_10", "epoch": 119, "quote": "107"})
            row = store.db.execute(
                "SELECT open,high,low,close,tick_count FROM candles_m1 WHERE symbol=? AND bucket_epoch=?",
                ("R_10", 60),
            ).fetchone()
            self.assertEqual(row, ("100", "107.0", "100.0", "107", 3))
            store.close()

if __name__ == "__main__":
    unittest.main()
