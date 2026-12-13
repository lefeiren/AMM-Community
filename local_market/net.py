"""Only two fixed HTTPS upstreams. No redirects, provider bodies or tokens in errors."""
import json
import urllib.request
from http.client import HTTPException
from urllib.parse import urlsplit


class MarketError(Exception):
    """Only safe, locally generated text may be passed to the UI."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request_json(url, payload=None, *, encoding='utf-8'):
    endpoint = urlsplit(url)
    if endpoint.scheme != 'https' or endpoint.netloc != (
        'api.tushare.pro' if payload is not None else 'web.ifzq.gtimg.cn'
    ):
        raise MarketError('行情服务地址无效')
    body = None if payload is None else json.dumps(payload).encode('utf-8')
    headers = {'Accept': 'application/json', 'User-Agent': 'AMM-Community/0.2.0'}
    if body is not None:
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=body, headers=headers)
    limit = 8 * 1024 * 1024
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=15) as response:
            data = response.read(limit + 1)
        if len(data) > limit:
            raise MarketError('行情返回过大，请缩小范围')
        return json.loads(data.decode(encoding))
    except (OSError, HTTPException, ValueError, RecursionError) as exc:
        if getattr(exc, 'code', None) == 429:
            raise MarketError('数据源限流，请稍后重试') from None
        raise MarketError('行情请求失败，请检查网络、系统证书或稍后重试') from None
