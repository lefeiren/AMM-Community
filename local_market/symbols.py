import re

from .net import MarketError

INDEX_NAMES = {
    '000001.SH': '上证指数', '000300.SH': '沪深300', '000016.SH': '上证50',
    '000905.SH': '中证500', '000852.SH': '中证1000', '000688.SH': '科创50',
    '399001.SZ': '深证成指', '399006.SZ': '创业板指',
}


def is_stock(code):
    return isinstance(code, str) and bool(re.fullmatch(
        r'(?:6(?:0|8)[0-9]{4}\.SH|(?:00|30)[0-9]{4}\.SZ|(?:[48][0-9]|92)[0-9]{4}\.BJ)', code
    )) and code not in INDEX_NAMES


def parse_codes(value, source):
    if not isinstance(value, str):
        raise MarketError('请输入证券代码')
    codes = []
    for code in re.split(r'[,，;；\s]+', value.strip().upper()):
        if not code:
            continue
        if re.fullmatch('[0-9]{6}', code):
            code += '.SH' if code[0] == '6' else '.SZ' if code[0] in '03' else '.BJ'
        if code not in INDEX_NAMES and not is_stock(code):
            raise MarketError('代码格式不正确。请填写 A 股代码或支持的指数，如 000001.SH')
        if source == 'tencent' and code.endswith('.BJ'):
            raise MarketError('腾讯模式仅支持沪深股票和指定指数，北交所请使用 Tushare')
        if code not in codes:
            codes.append(code)
    if not 1 <= len(codes) <= 100:
        raise MarketError('请填写 1 至 100 个标的')
    return codes
