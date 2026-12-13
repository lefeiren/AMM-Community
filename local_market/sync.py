"""Single-writer daily refresh, also used by the optional --once command."""
from contextlib import closing, contextmanager
from datetime import datetime, timedelta, timezone
import sqlite3
import time
import uuid

from . import tencent, tushare
from .net import MarketError
from .store import key, open_db, read, save_rows, since, start_for, write, DEFAULT

CHINA = timezone(timedelta(hours=8))
DAY = timedelta(days=1)


def now():
    return datetime.now(CHINA)


def target(clock, scheduled):
    cutoff = (18, 30) if scheduled else (16, 30)
    day = clock.date()
    if (clock.hour, clock.minute) < cutoff:
        day -= DAY
    while day.weekday() >= 5:
        day -= DAY
    return day


def due(config, last, clock, token):
    """A missed slot is run on restart. Retry incomplete slots only once after 21:30."""
    if not config['auto'] or (config['source'] == 'tushare' and not token):
        return False
    day = target(clock, True)
    if last.get('target', '') < key(day):
        return True
    if last.get('target') == key(day) and not last.get('current') and last.get('started', '') < key(day) + '1830':
        return True
    retry_at = key(day) + '2130'
    return (last.get('target') == key(day) and not last.get('current')
            and last.get('started', '') < retry_at <= clock.strftime('%Y%m%d%H%M'))


@contextmanager
def writer(home):
    # Process lifetime lock, separate from the data file so readers never wait on requests.
    with closing(sqlite3.connect(home / 'writer.lock', timeout=0)) as lock:
        try:
            lock.execute('BEGIN EXCLUSIVE')
        except sqlite3.OperationalError:
            raise MarketError('另一个社区版进程正在更新，请稍后重试') from None
        yield


def synchronize(db, config, end, token, progress, force=False):
    source = config['source']
    if source == 'tushare' and not token:
        raise MarketError('请先提供个人 Tushare Token')
    provider = tencent if source == 'tencent' else tushare
    checked = 0
    problems = []
    next_call = 0.0
    latest = ''
    received = 0

    def request(fn, *args):
        nonlocal next_call
        wait = next_call - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        next_call = time.monotonic() + (1.3 if source == 'tushare' else 0.4)
        return fn(*args, token=token if source == 'tushare' else None)

    if config['mode'] == 'market':
        # Backfill the most recent 20 available days. Only batch downloads create day markers.
        known = dict(db.execute('SELECT day,n FROM market_days ORDER BY day DESC LIMIT 60'))
        found = 0
        for offset in range(60):
            day = end - offset * DAY
            if found == 20:
                break
            if day.weekday() >= 5:
                continue
            label = key(day)
            if not force and label in known and found >= 2:
                found += 1
                continue
            progress(f'全市场 · {label} · 已有 {found}/20 日')
            try:
                rows = request(provider.fetch_day, label)
                if not rows and label in known:
                    problems.append(label + ' · 未返回日线，已保留原数据')
                if rows and len(rows) < known.get(label, 0):
                    raise MarketError('返回数量少于上次，已保留原数据')
                if rows:
                    save_rows(db, source, rows, market_day=label)
                    received += len(rows)
                    latest = max(latest, label)
                    if label == key(end):
                        checked = len(rows)
                if rows or label in known:
                    found += 1
            except MarketError as exc:
                problems.append(f'{label} · {exc}')
                break
        if found < 20:
            problems.append(f'本轮仅确认 {found}/20 日')
    else:
        codes = config['codes']
        first = since(end, config['years'])
        consecutive_errors = 0
        for i, code in enumerate(codes, 1):
            progress(f'{code} · {i}/{len(codes)}')
            start = first if force else start_for(db, source, code, first)
            cursor, rows = start, []
            try:
                while cursor <= end:
                    # Evenly split spans so a one-year refresh does not leave a one-day tail.
                    length = (end - cursor).days + 1
                    chunks = (length + 364) // 365
                    through = cursor + (length // chunks - 1) * DAY
                    rows.extend(request(provider.fetch, code, key(cursor), key(through)))
                    cursor = through + DAY
                if rows:
                    save_rows(db, source, rows, first=start)
                    received += len(rows)
                    latest = max(latest, rows[-1]['date'])
                if rows and rows[-1]['date'] == key(end):
                    checked += 1
                else:
                    problems.append(code + (' · 最新 ' + rows[-1]['date'] if rows else ' · 未返回日线'))
                consecutive_errors = 0
            except MarketError as exc:
                problems.append(f'{code} · {exc}')
                consecutive_errors += 1
                if consecutive_errors >= 3:
                    problems.append('连续三次请求失败，已暂停本轮')
                    break
    return dict(current=bool(checked and not problems), received=received, checked=checked,
                latest=latest, issues=problems)


def run(home, token, progress, config=None, *, scheduled=False, force=False, clock=None):
    with writer(home), closing(open_db(home)) as db:
        clock = clock or now()
        if config is None:
            config = read(db, 'config', DEFAULT)
        if scheduled and not due(config, read(db, 'report', {}), clock, token):
            return None
        if config['source'] == 'tushare' and not token:
            raise MarketError('请先提供个人 Tushare Token')
        end = target(clock, scheduled)
        report = dict(id=uuid.uuid4().hex, target=key(end), started=clock.strftime('%Y%m%d%H%M'),
                      current=False, received=0, checked=0, latest='', issues=['上次更新未完成'])
        with db:
            if config['codes']:
                write(db, 'last_list', config['codes'])
            write(db, 'config', config)
            write(db, 'report', report)
        try:
            report.update(synchronize(db, config, end, token, progress, force))
        except MarketError as exc:
            report['issues'] = [str(exc)]
        except Exception:
            report['issues'] = ['更新中断，请检查本地存储与行情服务']
        report['id'] = uuid.uuid4().hex
        report['finished'] = now().strftime('%Y-%m-%d %H:%M')
        with db:
            write(db, 'report', report)
        return report
