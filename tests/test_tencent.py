"""纯合成的腾讯适配器测试。"""

import unittest
from unittest.mock import patch

from local_market.net import MarketError
from local_market.tencent import fetch


def bar(day="2024-02-29", volume="2000", amount="210"):
    return [day, "10", "11", "12", "9", volume, {}, "0.7", amount]


def response(rows, symbol="sh600519"):
    quote = ["1", "示例标的", symbol[2:]]
    return {"code": 0, "data": {symbol: {"qt": {symbol: quote}, "day": rows}}}


@patch("local_market.tencent.request_json")
class TencentTest(unittest.TestCase):
    def test_raw_daily_mapping_and_bounds(self, request):
        request.return_value = response([bar(), bar("2024-02-26"), bar("2024-02-27")])
        rows = fetch("600519.SH", "20240227", "20240229", token="never-sent")
        request.assert_called_once_with(
            "https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?"
            "param=sh600519,day,2024-02-27,2024-02-29,3,"
        )
        self.assertEqual([b["date"] for b in rows], ["20240227", "20240229"])
        self.assertEqual(rows[-1], {
            "code": "600519.SH", "name": "示例标的", "kind": "stock", "date": "20240229",
            "open": 10, "close": 11, "high": 12, "low": 9, "volume": 2000, "amount": .021,
        })

    def test_individual_units_and_indices(self, request):
        for symbol in ("sh688001", "sh689009", "sz000001", "sz399006", "sh000001", "sh000300"):
            with self.subTest(symbol=symbol):
                star = symbol.startswith("sh68")
                index = symbol.startswith(("sz399", "sh000"))
                row = bar(volume="200001" if star else "2000", amount="999999" if index else "210")
                request.return_value = response([row], symbol)
                code = symbol[2:] + "." + symbol[:2].upper()
                result, = fetch(code, "20240229", "20240229")
                self.assertEqual(result["kind"], "index" if index else "stock")
                self.assertEqual(result["volume"], 2000.01 if star else 2000)

    def test_no_data_is_not_zero(self, request):
        for rows in ([], [bar("2024-02-28")]):
            request.return_value = response(rows)
            self.assertEqual(fetch("600519.SH", "20240229", "20240229"), [])
        request.return_value = response([bar(volume=None)[:6], bar("2024-03-01", "0", "0")])
        first, second = fetch("600519.SH", "20240229", "20240301")
        self.assertIsNone(first["amount"])
        self.assertIsNone(first["volume"])
        self.assertEqual((second["amount"], second["volume"]), (0, 0))

    def test_long_ranges_are_bounded(self, request):
        request.side_effect = [
            response([bar("2023-12-29")]), response([bar("2023-12-29"), bar("2024-01-02")])
        ]
        rows = fetch("600519.SH", "20230101", "20240102")
        self.assertEqual([r["date"] for r in rows], ["20231229", "20240102"])
        self.assertIn("2023-01-01,2023-12-31,365,", request.call_args_list[0].args[0])
        self.assertIn("2024-01-01,2024-01-02,2,", request.call_args_list[1].args[0])

    def test_invalid_inputs_never_reach_network(self, request):
        for args in (("920001.BJ", "20240229", "20240229"),
                     ("600519.SH&abc", "20240229", "20240229"),
                     ("600519.SH", "20240229", "20240228"),
                     ("600519.SH", "20240229", "20240230")):
            with self.assertRaises(MarketError):
                fetch(*args)
        request.assert_not_called()

    def test_bad_responses_fail_closed(self, request):
        adjusted = response([])
        item = adjusted["data"]["sh600519"]
        del item["day"]
        item["qfqday"] = [bar()]
        mismatch = response([bar()])
        mismatch["data"]["sh600519"]["qt"]["sh600519"][2] = "000001"
        for payload in (
            [], {"code": -1, "msg": "private"}, adjusted, mismatch, response([bar()], "sz000001"),
            response([bar(), bar()]), response([bar("2024-02-30")]), response([bar("2024-03-01")]),
            response([bar(volume="-1")]), response([bar(amount="NaN")]), response([bar()[:4]]),
            response([bar(amount="21000")]), response([["2024-02-29", 10, 11, 9, 8, 2000]]),
        ):
            request.return_value = payload
            with self.assertRaises(MarketError) as caught:
                fetch("600519.SH", "20240229", "20240229")
            self.assertNotIn("private", str(caught.exception))
