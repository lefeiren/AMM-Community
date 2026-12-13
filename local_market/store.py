"""Each provider has its own rows. Config holds only validated, non-secret options."""
from contextlib import closing
from datetime import datetime, timedelta
import json
import re
import sqlite3

from .net import MarketError
from .symbols import parse_codes

DEFAULT = dict(source='tencent', mode='list', years=1, auto=False, codes=[
    '600519.SH', '000001.SZ', '300750.SZ', '601318.SH', '600036.SH', '000333.SZ',
    '000001.SH', '000300.SH',
])


def options(body):
    source, mode = body.get('source'), body.get('mode')
    years, auto = body.get('years'), body.get('auto')
    if (source not in ('tencent', 'tushare') or mode not in ('list', 'market')
            or (mode == 'market' and source != 'tushare') or type(auto) is not bool
            or type(years) is not int or years not in (1, 2, 5)):
        raise MarketError('请选择有效的数据源、范围和更新方式')
    codes = parse_codes(body['codes'], source) if mode == 'list' and 'codes' in body else []
    if mode == 'list' and not codes:
        raise MarketError('请填写证券代码')
    return dict(source=source, mode=mode, years=years, auto=auto, codes=codes)


def key(day):
    return day.strftime('%Y%m%d')


def date_of(value):
    return datetime.strptime(value, '%Y%m%d').date()


def since(end, years):
    try:
        return end.replace(year=end.year - years)
    except ValueError:  # Feb 29
        return end.replace(year=end.year - years, day=28)


def open_db(home):
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(home / 'market.sqlite3', timeout=6)
    db.row_factory = sqlite3.Row
    return db


def initialize(home):
    with closing(open_db(home)) as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS assets(
            source TEXT, code TEXT, kind TEXT, name TEXT, sector TEXT,
            PRIMARY KEY (source,code));
        CREATE TABLE IF NOT EXISTS bars(
            source TEXT, code TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL,
            volume REAL, amount REAL, batch INTEGER DEFAULT 0, PRIMARY KEY (source,code,date)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS windows(
            source TEXT, code TEXT, first_day TEXT, last_day TEXT, PRIMARY KEY (source,code));
        CREATE INDEX IF NOT EXISTS batch_dates ON bars(source,date) WHERE batch=1;
        CREATE TABLE IF NOT EXISTS market_days(day TEXT PRIMARY KEY, n INTEGER);
        """)


def read(db, k, default=None):
    row = db.execute('SELECT value FROM state WHERE k=?', (k,)).fetchone()
    return json.loads(row[0]) if row else default


def write(db, k, value):
    db.execute('INSERT OR REPLACE INTO state VALUES (?,?)', (k, json.dumps(value)))


def start_for(db, source, symbol, first):
    # A single market-wide snapshot must never count as a historical backfill.
    row = db.execute('SELECT first_day,last_day FROM windows WHERE source=? AND code=?',
                     (source, symbol)).fetchone()
    if not row or row[0] > key(first):
        return first
    latest = row[1]
    return max(first, date_of(latest) - timedelta(days=7)) if latest else first


def save_rows(db, source, rows, first=None, market_day=None):
    if not rows:
        return
    # Adapters already validated identity, the requested date range, OHLC and units.
    assets = {}
    for row in rows:
        code = row['code']
        name = (row.get('name') or code).strip() or code
        sector = (row.get('sector') or '').strip()
        if (len(name) > 50 or len(sector) > 50
                or re.search(r'[\x00-\x1f\u202a-\u202e\u2066-\u2069]', name + sector)):
            raise MarketError('标的名称或行业格式异常')
        assets[code] = (source, code, row['kind'], name, sector)
    if market_day:
        prior = {r[0] for r in db.execute(
            'SELECT code FROM bars WHERE source=? AND date=? AND batch=1', (source, market_day))}
        if not prior.issubset(assets):
            raise MarketError('本次行情缺少先前已有的个股，已保留原数据')
    with db:
        db.executemany("""
            INSERT INTO assets VALUES(?,?,?,?,?) ON CONFLICT(source,code) DO UPDATE SET
            name=CASE WHEN excluded.name=excluded.code THEN assets.name ELSE excluded.name END,
            sector=coalesce(nullif(excluded.sector,''), assets.sector)
        """, assets.values())
        db.executemany("""
            INSERT INTO bars VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(source,code,date) DO UPDATE SET
            batch=max(batch,excluded.batch), open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close,
            volume=coalesce(excluded.volume,bars.volume), amount=coalesce(excluded.amount,bars.amount)
        """, ((source, r['code'], r['date'], r['open'], r['high'], r['low'], r['close'],
               r.get('volume'), r.get('amount'), int(bool(market_day))) for r in rows))
        if first:
            db.execute("""INSERT INTO windows VALUES (?,?,?,?) ON CONFLICT(source,code)
                        DO UPDATE SET first_day=min(first_day,excluded.first_day), last_day=max(last_day,excluded.last_day)""",
                       (source, rows[0]['code'], key(first), max(r['date'] for r in rows)))
        if market_day:
            db.execute('INSERT OR REPLACE INTO market_days VALUES (?,?)', (market_day, len(rows)))


def records(db, config):
    source, codes = config['source'], config['codes']
    if config['mode'] == 'market':
        where = "batch=1 AND kind='stock' AND date IN (SELECT day FROM market_days ORDER BY day DESC LIMIT 20)"
        params = [source]
    else:
        where = 'code IN (' + ','.join('?' for _ in codes) + ')'
        params = [source, *codes]
        last = db.execute('SELECT max(date) FROM bars WHERE source=? AND ' + where, params).fetchone()[0]
        if not last:
            return []
        where += ' AND date>=?'
        params.append(key(since(date_of(last), config['years'])))
    sql = """SELECT kind,code,name,sector,date,open,high,low,close,volume,amount FROM bars
             JOIN assets USING(source,code) WHERE source=? AND """ + where
    return [dict(r) for r in db.execute(sql + ' ORDER BY code,date', params)]
