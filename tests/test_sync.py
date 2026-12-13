"""在临时库中回放更新、重启和切换范围，全程使用模拟行情与中国时区时钟。"""

import subprocess
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from local_market import store, symbols, sync
from local_market.net import MarketError


A, B, C = "600519.SH", "000001.SZ", "300750.SZ"
FRIDAY = "20250103"


def clock(stamp):
    return datetime.strptime(stamp, "%Y%m%d %H:%M").replace(tzinfo=sync.CHINA)


def options(codes=A, source="tencent", years=1, auto=True, mode="list"):
    return store.options(dict(codes=codes, source=source, years=years, auto=auto, mode=mode))


def bar(code=A, day=FRIDAY, close=10, **overrides):
    row = dict(code=code, date=day, kind="stock", name="示例" + code, sector="样本行业",
               open=10, high=13, low=8, close=close, volume=100, amount=0.001)
    row.update(overrides)
    return row


class SettingsTests(unittest.TestCase):
    def test_normalize_validate_and_remove_unrelated_settings(self):
        body = dict(codes="600519，000001   000001.sh;600519.SH 920001", token="fiction",
                    source="tushare", mode="list", years=5, auto=False)
        config = store.options(body)
        self.assertEqual(config["codes"], [A, B, "000001.SH", "920001.BJ"])
        self.assertNotIn("token", config)
        self.assertFalse(symbols.is_stock("000001.SH"))
        self.assertTrue(symbols.is_stock(B))
        for change in (dict(source="tencent"), dict(source="tencent", mode="market"),
                       dict(codes="399300.SZ"), dict(codes=""), dict(codes="600519.SZ"),
                       dict(years=True), dict(auto=1), dict(source="unknown"),
                       dict(codes=",".join(str(600000 + i) for i in range(101)))):
            with self.subTest(change=change), self.assertRaises(MarketError):
                store.options({**body, **change})

    def test_target_cutoffs_and_weekend(self):
        for scheduled, start in ((False, "16:30"), (True, "18:30")):
            moment = clock("20250106 " + start)
            self.assertEqual(sync.target(moment, scheduled), date(2025, 1, 6))
            self.assertEqual(sync.target(moment - timedelta(minutes=1), scheduled), date(2025, 1, 3))
            self.assertEqual(sync.target(clock("20250105 20:00"), scheduled), date(2025, 1, 3))
        self.assertEqual(store.since(date(2024, 2, 29), 1), date(2023, 2, 28))


class SyncTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name) / "isolated"
        store.initialize(self.home)
        self.db = store.open_db(self.home)
        self.addCleanup(self.db.close)
        self.now = self.mock(sync, "now")
        self.mock(sync, "time").monotonic.return_value = 0
        self.tencent = self.mock(sync.tencent, "fetch")
        self.tushare = self.mock(sync.tushare, "fetch")
        self.batch = self.mock(sync.tushare, "fetch_day")
        self.tencent.return_value = []
        self.tushare.return_value = []
        self.batch.return_value = []

    def mock(self, module, name):
        stub = patch.object(module, name)
        self.addCleanup(stub.stop)
        return stub.start()

    def refresh(self, stamp=FRIDAY + " 18:30", config=None, token="fiction", **kwargs):
        self.now.return_value = clock(stamp)
        return sync.run(self.home, token, lambda _: None, config, **kwargs)

    def test_automatic_missing_slot_restart_and_single_retry(self):
        # 每次 run 都重新打开数据库，只能依赖磁盘保存的配置与报告。
        with self.db:
            store.write(self.db, "config", options())
            store.write(self.db, "report", dict(target="20250102", current=True))
        self.assertIsNone(self.refresh("20250103 18:29", scheduled=True))
        initial = self.refresh(scheduled=True)
        self.assertFalse(initial["current"])
        self.assertEqual(initial["target"], FRIDAY)
        self.assertIsNone(self.refresh("20250103 21:29", scheduled=True))
        retry = self.refresh("20250103 21:30", scheduled=True)
        self.assertFalse(retry["current"])
        self.assertEqual(retry["started"], "202501032130")
        self.assertIsNone(self.refresh("20250103 21:31", scheduled=True))
        self.assertIsNone(self.refresh("20250105 22:00", scheduled=True))

        # 周一关机，周二开机时补周一；完成后的同一时段不再请求。
        self.tencent.side_effect = lambda code, start, end, token: [bar(code, end)]
        restored = self.refresh("20250107 08:00", scheduled=True)
        self.assertTrue(restored["current"])
        self.assertEqual(restored["target"], "20250106")
        self.assertEqual(store.read(self.db, "report"), restored)
        self.tencent.reset_mock()
        self.assertIsNone(self.refresh("20250107 09:00", scheduled=True))
        self.tencent.assert_not_called()
        self.assertTrue(self.refresh("20250107 18:30", scheduled=True)["current"])
        self.assertIsNone(self.refresh("20250107 21:30", scheduled=True))

    def test_no_auto_without_opt_in_or_missing_key(self):
        self.assertIsNone(self.refresh(config=options(auto=False), scheduled=True))
        config = options(source="tushare")
        self.assertIsNone(self.refresh(config=config, token=None, scheduled=True))
        with self.assertRaises(MarketError):
            self.refresh(config=config, token=None)
        self.tencent.assert_not_called()
        self.tushare.assert_not_called()
        self.assertIsNone(store.read(self.db, "config"))

    def test_idempotent_updates_isolate_data_sources(self):
        store.save_rows(self.db, "tencent", [bar()])
        store.save_rows(self.db, "tencent", [bar(close=11, volume=None, amount=0, name=A, sector="")])
        store.save_rows(self.db, "tushare", [bar(close=12, name="独立名称")])
        self.assertEqual(store.records(self.db, options()), [bar(close=11, amount=0)])
        self.assertEqual(store.records(self.db, options(source="tushare")),
                         [bar(close=12, name="独立名称")])
        with self.assertRaises(MarketError):
            store.save_rows(self.db, "tencent", [bar(close=9), bar(B, name="错误\n名称")])
        self.assertEqual(store.records(self.db, options()), [bar(close=11, amount=0)])

    def test_one_failed_second_chunk_one_empty_and_one_current(self):
        previous = [bar(A, "20250102"), bar(B, "20250102")]
        store.save_rows(self.db, "tencent", previous)
        self.tencent.side_effect = [
            [bar(A, "20240308")], MarketError("模拟断线"), [], [], [], [bar(C)],
        ]
        config = options(f"{A},{B},{C}")
        result = self.refresh(config=config)
        self.assertFalse(result["current"])
        self.assertEqual((result["received"], result["checked"]), (1, 1))
        self.assertIn(A, str(result["issues"]))
        self.assertIn(B, str(result["issues"]))
        self.assertCountEqual(store.records(self.db, config), previous + [bar(C)])
        self.assertTrue(all(c.kwargs["token"] is None for c in self.tencent.call_args_list))
        self.assertNotIn("fiction", str(store.read(self.db, "config")))

    def test_extend_window_and_increment_across_year_boundary(self):
        self.tencent.side_effect = lambda code, start, end, token: [bar(code, end)]
        self.refresh("20241231 19:00", options())
        self.tencent.reset_mock()
        self.refresh()
        self.tencent.assert_called_once_with(A, "20241224", FRIDAY, token=None)
        self.tencent.reset_mock()
        self.refresh(config=options(years=5))
        cursor = date(2020, 1, 3)
        for call in self.tencent.call_args_list:
            _, start, end = call.args
            self.assertEqual(store.date_of(start), cursor)
            cursor = store.date_of(end) + timedelta(days=1)
            self.assertIn((cursor - store.date_of(start)).days, range(1, 366))
        self.assertEqual(cursor, date(2025, 1, 4))
        self.assertGreater(len(store.records(self.db, options(years=5))),
                           len(store.records(self.db, options(years=1))))

    def test_market_window_and_list_switch_require_different_backfills(self):
        market, watch = options(source="tushare", mode="market"), options(source="tushare")
        self.batch.side_effect = lambda day, token: [] if day == "20250101" else [bar(A, day), bar(B, day)]
        self.assertTrue(self.refresh(config=market)["current"])
        rows = store.records(self.db, market)
        self.assertEqual(len(rows), 40)
        self.assertNotIn("20250101", {r["date"] for r in rows})
        self.assertTrue(all(store.date_of(r["date"]).weekday() < 5 for r in rows))
        self.batch.reset_mock()
        self.assertTrue(self.refresh("20250106 18:30")["current"])
        # 只复拉最近的两个有数据日，之前未返回的日期仍可补录。
        self.assertEqual([c.args[0] for c in self.batch.call_args_list], ["20250106", FRIDAY, "20250101"])
        self.assertNotIn(rows[0], store.records(self.db, market))
        self.tushare.side_effect = [[bar(A, "20240403")], [bar(A, "20250106")]]
        self.assertTrue(self.refresh("20250106 18:30", watch)["current"])
        self.assertEqual(self.tushare.call_args_list[0].args[1], "20240106")
        self.assertIn(bar(A, "20240403"), store.records(self.db, watch))
        self.assertNotIn(bar(A, "20240403"), store.records(self.db, market))
        # 同日通过自选下载的新代码不会伪装成整批成分。
        store.save_rows(self.db, "tushare", [bar(C, "20250106")])
        self.assertEqual(len(store.records(self.db, market)), 40)

    def test_market_missing_member_keeps_previous_batch_even_at_same_size(self):
        config = options(source="tushare", mode="market")
        store.save_rows(self.db, "tushare", [bar(), bar(B)], market_day=FRIDAY)
        for rows in ([bar(close=12)], [bar(close=12), bar(C)]):
            self.batch.return_value = rows
            result = self.refresh(config=config)
            self.assertFalse(result["current"])
            self.assertTrue(result["issues"])
            self.assertEqual(store.records(self.db, config), [bar(B), bar()])

    def test_market_missing_previous_day_keeps_rows_and_reports_problem(self):
        config = options(source="tushare", mode="market")
        self.batch.side_effect = lambda day, token: [bar(A, day)]
        self.assertTrue(self.refresh(config=config)["current"])
        before = store.records(self.db, config)
        self.batch.side_effect = lambda day, token: [] if day == "20250102" else [bar(A, day)]
        result = self.refresh()
        self.assertFalse(result["current"])
        self.assertIn("20250102", str(result["issues"]))
        self.assertEqual(store.records(self.db, config), before)

    def test_second_process_cannot_write_during_update(self):
        script = """
import sys
from pathlib import Path
from local_market.sync import MarketError, writer
try:
    with writer(Path(sys.argv[1])):
        print("acquired")
except MarketError:
    print("busy")
"""
        def other_writer():
            return subprocess.run(
                [sys.executable, "-B", "-c", script, str(self.home)], check=True,
                cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, timeout=10,
            ).stdout.strip()

        with sync.writer(self.home):
            self.assertEqual(other_writer(), "busy")
            self.assertEqual(store.records(self.db, options()), [])
        self.assertEqual(other_writer(), "acquired")


if __name__ == "__main__":
    unittest.main()
