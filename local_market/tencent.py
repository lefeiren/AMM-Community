"""腾讯公开日 K。只读取不复权 day，绝不转发个人 Token。"""

import re
from datetime import date, timedelta

from .net import MarketError, request_json
from .symbols import INDEX_NAMES, is_stock

_URL = "https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get"


def _date(value, dashed=False):
    if isinstance(value, str) and re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}" if dashed else r"[0-9]{8}", value
    ):
        try:
            return date.fromisoformat(value if dashed else f"{value[:4]}-{value[4:6]}-{value[6:]}")
        except ValueError:
            pass
    raise MarketError("腾讯日线日期无效")


def _number(value, optional=False):
    if optional and value in (None, "", "-", "--"):
        return None
    if type(value) in (str, int, float) and re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", str(value)):
        number = float(value)
        if number <= 1e15 and (optional or number > 0):
            return number
    raise MarketError("腾讯日线数值异常")


def _query(code, symbol, start, end):
    # 腾讯按截止日倒取最近 N 根，可能返回早于 start 的交易日。
    count = (end - start).days + 1
    payload = request_json(f"{_URL}?param={symbol},day,{start},{end},{count},")
    if not isinstance(payload, dict) or type(payload.get("code")) is not int or payload["code"]:
        raise MarketError("腾讯行情请求失败，请检查证券代码或稍后再试")
    data = payload.get("data")
    item = data.get(symbol) if isinstance(data, dict) else None
    if not isinstance(item, dict) or not isinstance(item.get("day"), list):
        raise MarketError("腾讯未返回该标的的不复权日线")
    quotes = item.get("qt")
    quote = quotes.get(symbol) if isinstance(quotes, dict) else None
    if (not isinstance(quote, list) or len(quote) < 3 or quote[2] != code[:6]
            or not isinstance(quote[1], str) or not quote[1].strip()):
        raise MarketError("腾讯证券名称或代码异常")

    kind = "index" if code in INDEX_NAMES else "stock"
    seen, bars = set(), []
    for row in item["day"]:
        if not isinstance(row, list) or len(row) < 6:
            raise MarketError("腾讯日线字段不完整")
        day = _date(row[0], dashed=True)
        if day < start:
            continue
        if day > end or day in seen:
            raise MarketError("腾讯日线日期越界或重复")
        seen.add(day)
        opening, close, high, low = map(_number, row[1:5])
        if not (low <= opening <= high and low <= close <= high):
            raise MarketError("腾讯日线价格区间异常")
        # 沪深普通股与指数为手，科创板为股。增强日线第 9 列是万元。
        volume = _number(row[5], optional=True)
        if volume is not None and symbol.startswith(("sh688", "sh689")):
            volume /= 100
        amount = _number(row[8], optional=True) if len(row) >= 9 else None
        if amount is not None:
            amount /= 10000
        # 粗查数量级，防止源端悄然切换成交量或金额单位。指数点位不是成交均价。
        if kind == "stock" and volume and amount:
            if not low / 10 <= amount * 1e6 / volume <= high * 10:
                raise MarketError("腾讯日线成交量与成交额单位异常")
        bars.append({
            "kind": kind, "code": code, "name": quote[1].strip(), "date": day.strftime("%Y%m%d"),
            "open": opening, "close": close, "high": high, "low": low,
            "volume": volume, "amount": amount,
        })
    return sorted(bars, key=lambda bar: bar["date"])


def fetch(code, start, end, token=None):
    """按自然日闭区间获取沪深股票和指定指数日线，分段以免上游截断。"""
    if (not isinstance(code, str) or code.endswith(".BJ")
            or (code not in INDEX_NAMES and not is_stock(code))):
        raise MarketError("腾讯行情仅支持沪深股票和指定指数")
    symbol = code[-2:].lower() + code[:6]
    first, last = _date(start), _date(end)
    if first > last:
        raise MarketError("起始日期不能晚于结束日期")
    result = []
    while first <= last:
        through = first + min(last - first, timedelta(days=364))
        result.extend(_query(code, symbol, first, through))
        if through == last:
            break
        first = through + timedelta(days=1)
    return result
