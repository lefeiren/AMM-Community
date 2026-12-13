"""Tushare Pro 原始日线。仅使用调用方显式传入的个人凭据。"""

import hashlib
import math
import re
import threading
import time
from datetime import date, timedelta

from .net import MarketError, request_json
from .symbols import INDEX_NAMES, is_stock

_URL = "https://api.tushare.pro"
_BAR_FIELDS = "ts_code,trade_date,open,high,low,close,vol,amount"
_CATALOG_FIELDS = "ts_code,name,industry"
_CATALOG_LOCK = threading.Lock()
_catalog_cache = (None, 0, {})


def _query(api, params, fields, token):
    if not isinstance(token, str) or not token.strip():
        raise MarketError("请先配置个人 Tushare Token")
    result = request_json(_URL, {
        "api_name": api, "params": params, "fields": fields, "token": token.strip(),
    })
    # 不回显上游 msg 或原始响应，错误消息可能携带敏感参数。
    if not isinstance(result, dict) or type(result.get("code")) is not int:
        raise MarketError("Tushare 响应格式异常")
    if result["code"]:
        raise MarketError(f"Tushare {api} 请求失败，请检查 Token、接口权限和调用频率")
    data = result.get("data")
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise MarketError("Tushare 返回的数据不完整")
    items, names = data["items"], data.get("fields")
    if data.get("has_more") or result.get("has_more") or len(items) >= 6000:
        raise MarketError(f"Tushare {api} 结果可能截断，已停止本次导入")
    if not items and names == []:
        return []
    if (not isinstance(names, list) or not all(isinstance(n, str) for n in names)
            or len(set(names)) != len(names) or not set(fields.split(",")) <= set(names)
            or any(not isinstance(row, list) or len(row) != len(names) for row in items)):
        raise MarketError(f"Tushare {api} 字段或列数异常")
    return [dict(zip(names, row)) for row in items]


def _catalog(token):
    """每个本地进程只缓存最近一份在市名单，不保留明文 Token。"""
    global _catalog_cache
    key = hashlib.sha256(token.strip().encode()).digest()
    with _CATALOG_LOCK:
        cached_key, until, names = _catalog_cache
        if key == cached_key and time.monotonic() < until:
            return names
        names = {}
        try:
            rows = _query("stock_basic", {"list_status": "L"}, _CATALOG_FIELDS, token)
            for row in rows:
                code, name, sector = row["ts_code"], row["name"], row["industry"]
                if isinstance(code, str) and isinstance(name, str) and name.strip():
                    names[code] = (name.strip(), sector.strip() if isinstance(sector, str) else "")
        except MarketError:
            # stock_basic 权限可能高于 daily，允许只使用证券代码。
            pass
        _catalog_cache = (key, time.monotonic() + (3600 if names else 300), names)
        return names


def _day(value):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{8}", value):
        try:
            return date(int(value[:4]), int(value[4:6]), int(value[6:]))
        except ValueError:
            pass
    raise MarketError("Tushare 日期应为有效的 YYYYMMDD")


def _number(value, optional=False):
    if optional and value is None:
        return None
    if (type(value) not in (float, int) or not 0 <= value <= 1e15
            or not math.isfinite(value) or (not optional and not value)):
        raise MarketError("Tushare 日线数值异常")
    return float(value)


def _bars(rows, start, end, token, code=None):
    is_index = code in INDEX_NAMES
    seen, bars = set(), []
    for row in rows:
        symbol, day = row["ts_code"], row["trade_date"]
        if (not isinstance(symbol, str) or (not is_index and not is_stock(symbol))
                or (code is not None and symbol != code)
                or not start <= _day(day) <= end or (symbol, day) in seen):
            raise MarketError("Tushare 日线代码或日期不匹配，或记录重复")
        seen.add((symbol, day))
        prices = {field: _number(row[field]) for field in ("open", "high", "low", "close")}
        if not all(prices["low"] <= prices[k] <= prices["high"] for k in ("open", "close")):
            raise MarketError("Tushare 日线价格区间异常")
        amount = _number(row["amount"], optional=True)
        bars.append({
            "kind": "index" if is_index else "stock", "code": symbol, "date": day, **prices,
            "volume": _number(row["vol"], optional=True),  # 手
            "amount": None if amount is None else amount / 100000,  # 千元转亿元
        })
    names = _catalog(token) if bars and not is_index else {}
    for bar in bars:
        symbol = bar["code"]
        bar["name"], bar["sector"] = names.get(symbol, (INDEX_NAMES.get(symbol, symbol), ""))
    return sorted(bars, key=lambda bar: (bar["date"], bar["code"]))


def fetch(code, start, end, token=None):
    """含首尾，每段至多 365 个自然日，停牌日不补值。"""
    if not isinstance(code, str) or (code not in INDEX_NAMES and not is_stock(code)):
        raise MarketError("Tushare 证券代码无效")
    first, last = _day(start), _day(end)
    if first > last:
        raise MarketError("起始日期不能晚于结束日期")
    api = "index_daily" if code in INDEX_NAMES else "daily"
    result = []
    while first <= last:
        through = first + min(last - first, timedelta(days=364))
        params = {"ts_code": code, "start_date": first.strftime("%Y%m%d"),
                  "end_date": through.strftime("%Y%m%d")}
        rows = _query(api, params, _BAR_FIELDS, token)
        result.extend(_bars(rows, first, through, token, code))
        if through == last:
            break
        first = through + timedelta(days=1)
    return result


def fetch_day(day, token=None):
    """按交易日获取全市场可得股票原始日线，不含指数。"""
    when = _day(day)
    rows = _query("daily", {"trade_date": day}, _BAR_FIELDS, token)
    return _bars(rows, when, when, token)
