"""离线测试个人 Tushare 接入。所有响应均为模拟样本。"""

import unittest
from unittest.mock import patch

from local_market import tushare as ts


def response(*items, columns="trade_date,ts_code,open,close,low,high,amount,vol"):
    # 特意与请求字段顺序不同。
    return {"code": 0, "data": {"fields": columns.split(","), "items": list(items)}}


def bar(code="000001.SZ", day="20240229"):
    return [day, code, 10.2, 10.4, 10, 11, 120200.5, 982.23]


class TushareTest(unittest.TestCase):
    def setUp(self):
        mock = patch.object(ts, "request_json")
        self.request = mock.start()
        self.addCleanup(mock.stop)
        cache = patch.object(ts, "_catalog_cache", (None, 0, {}))
        cache.start()
        self.addCleanup(cache.stop)

    def test_batch_units_and_shared_metadata(self):
        missing = bar("600519.SH")
        missing[-2:] = [None, 0]
        self.request.side_effect = [
            response(missing, bar()),
            response(["000001.SZ", "银行", "样本银行"], columns="ts_code,industry,name"),
            response(bar()),
        ]
        first, second = ts.fetch_day("20240229", token="fake")
        self.assertEqual(first, {
            "kind": "stock", "code": "000001.SZ", "name": "样本银行", "sector": "银行",
            "date": "20240229", "open": 10.2, "high": 11, "low": 10, "close": 10.4,
            "volume": 982.23, "amount": 1.202005,
        })
        self.assertIsNone(second["amount"])
        self.assertEqual((second["volume"], second["name"]), (0, "600519.SH"))
        self.assertEqual(ts.fetch("000001.SZ", "20240229", "20240229", "fake"), [first])
        requests = self.request.call_args_list
        self.assertEqual([call.args[1]["api_name"] for call in requests],
                         ["daily", "stock_basic", "daily"])
        self.assertTrue(all(call.args[0] == "https://api.tushare.pro" for call in requests))
        self.assertEqual(requests[0].args[1]["params"], {"trade_date": "20240229"})
        self.assertEqual(requests[0].args[1]["token"], "fake")

    def test_catalog_optional_and_separate_for_different_keys(self):
        self.request.side_effect = [
            response(bar()), {"code": 2002, "msg": "denied"}, response(bar()),
            response(bar()), response(["000001.SZ", "银行", "样本银行"], columns="ts_code,industry,name"),
        ]
        for _ in range(2):
            stock, = ts.fetch_day("20240229", token="first-test")
            self.assertEqual((stock["name"], stock["sector"]), ("000001.SZ", ""))
        stock, = ts.fetch_day("20240229", token="second-test")
        self.assertEqual(stock["name"], "样本银行")
        self.assertNotIn("second-test", repr(ts._catalog_cache))

    def test_index_sorted_and_split_over_leap_year(self):
        for code in ("000001.SH", "000300.SH", "399006.SZ"):
            with self.subTest(code=code):
                self.request.reset_mock()
                self.request.side_effect = [
                    response(bar(code, "20241230"), bar(code, "20240102")),
                    response(bar(code, "20241231")),
                ]
                result = ts.fetch(code, "20240101", "20241231", "fake")
                self.assertEqual([row["date"] for row in result], ["20240102", "20241230", "20241231"])
                self.assertTrue(all(row["kind"] == "index" and row["name"] == ts.INDEX_NAMES[code]
                                    for row in result))
                calls = [call.args[1] for call in self.request.call_args_list]
                self.assertEqual([call["api_name"] for call in calls], ["index_daily"] * 2)
                self.assertEqual([call["params"] for call in calls], [
                    {"ts_code": code, "start_date": "20240101", "end_date": "20241230"},
                    {"ts_code": code, "start_date": "20241231", "end_date": "20241231"},
                ])

    def test_holidays_and_no_implicit_token(self):
        with self.assertRaises(ts.MarketError):
            ts.fetch_day("20240229")
        with self.assertRaises(ts.MarketError):
            ts.fetch("000001.SZ", "20240229", "20240228", "fake")
        with self.assertRaises(ts.MarketError):
            ts.fetch_day("20240230", "fake")
        self.request.assert_not_called()
        self.request.return_value = response()
        self.assertEqual(ts.fetch_day("20240302", "fake"), [])
        self.request.assert_called_once()
        self.request.return_value = {"code": 0, "data": {"fields": [], "items": []}}
        self.assertEqual(ts.fetch_day("20240302", "fake"), [])

    def test_reject_truncation(self):
        partial = response(bar())
        partial["data"]["has_more"] = True
        for value in (partial, response(*([bar()] * 6000))):
            self.request.return_value = value
            with self.assertRaisesRegex(ts.MarketError, "截断"):
                ts.fetch_day("20240229", "fake")

    def test_bad_payloads_and_secret_redaction(self):
        bad_price = bar()
        bad_price[2] = 12
        for value in ({"code": 2002, "msg": "credentials: private-test"}, {}, [],
                      response(bar()[:-1]), response(bar(), bar()), response(bad_price),
                      response(bar()[:-1] + [float("nan")]), response(bar(day="20240228")),
                      response(bar("000001.SH"))):
            self.request.return_value = value
            with self.assertRaises(ts.MarketError) as exc:
                ts.fetch_day("20240229", "private-test")
            self.assertNotIn("private-test", str(exc.exception))
        self.request.return_value = response(bar())
        with self.assertRaises(ts.MarketError):
            ts.fetch("600519.SH", "20240229", "20240229", "fake")


if __name__ == "__main__":
    unittest.main()
