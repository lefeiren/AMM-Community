"""No file server, remote bind option, shared account or CORS."""
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading

from .net import MarketError
from .store import DEFAULT, initialize, open_db, options, read, records, write
from .symbols import INDEX_NAMES
from .sync import due, now, run, writer

ROOT = Path(__file__).resolve().parent


def page():
    build = ROOT.parent / 'dist' / 'index.html'
    if not build.is_file():
        build = ROOT.parent / 'AMM-Community.html'
    if not build.is_file():
        raise MarketError('请在完整解压的社区版目录启动，源码版请先运行 npm run check')
    html = build.read_text(encoding='utf-8')
    if "connect-src 'none'" not in html or 'ammLocal' not in html:
        raise MarketError('本地页面版本不匹配，请重新构建或使用完整安装包')
    html = html.replace("connect-src 'none'", "connect-src 'self'", 1)
    bridge = (ROOT / 'bridge.js').read_text(encoding='utf-8')
    return html.replace('</head>', '<script>' + bridge + '</script></head>', 1).encode()


class Local:
    def __init__(self, home, token=''):
        initialize(home)
        self.home = home
        self.token = token.strip()
        self.guard = threading.RLock()
        self.progress = self.error = ''

    def state(self):
        with self.guard, closing(open_db(self.home)) as db:
            db.execute('BEGIN')
            return dict(config=read(db, 'config', DEFAULT), configured=bool(read(db, 'config')),
                        report=read(db, 'report', {}), indices=INDEX_NAMES, hasToken=bool(self.token),
                        lastList=read(db, 'last_list', DEFAULT['codes']),
                        progress=self.progress, error=self.error)

    def snapshot(self):
        with closing(open_db(self.home)) as db:
            db.execute('BEGIN')
            config = read(db, 'config', DEFAULT)
            return dict(source=config['source'], mode=config['mode'], rows=records(db, config),
                        report=read(db, 'report', {}))

    def action(self, path, body):
        with self.guard:
            if self.progress:
                raise MarketError('本机正在更新，请等待本轮完成')
            if path == '/forget':
                self.token = ''
            elif path == '/pause':
                with writer(self.home), closing(open_db(self.home)) as db, db:
                    config = read(db, 'config', DEFAULT)
                    write(db, 'config', dict(config, auto=False))
            elif path == '/update':
                config = options(body)
                if config['source'] == 'tushare':
                    token = body.get('token', '')
                    if not isinstance(token, str) or len(token) > 512:
                        raise MarketError('Token 格式有误')
                    if not (token.strip() or self.token):
                        raise MarketError('请先提供个人 Tushare Token')
                    self.token = token.strip() or self.token
                self.start(config, force=body.get('force') is True)
            return self.state()

    def start(self, config=None, force=False):
        with self.guard:
            if self.progress:
                return
            self.progress = '准备更新…'
            self.error = ''
            threading.Thread(target=self.work, args=(config, force), daemon=True).start()

    def work(self, config, force):
        def progress(label):
            self.progress = label

        try:
            run(self.home, self.token, progress, config, scheduled=config is None, force=force)
        except MarketError as exc:
            self.error = str(exc)
        except Exception:
            self.error = '本机数据库暂时不可用，请检查磁盘空间和目录权限'
        finally:
            self.progress = ''

    def tick(self):
        with self.guard:
            if not self.progress:
                state = self.state()
                if due(state['config'], state['report'], now(), self.token):
                    self.start()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(12)

    def reply(self, code, body):
        is_page = isinstance(body, bytes)
        if not is_page:
            body = json.dumps(body, ensure_ascii=False, allow_nan=False,
                              separators=(',', ':')).encode()
        self.send_response(code)
        self.send_header('Content-Type', ('text/html' if is_page else 'application/json') + '; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Content-Security-Policy', "frame-ancestors 'none'")
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.end_headers()
        self.wfile.write(body)

    def dispatch(self):
        host = self.server.address
        origin = 'http://' + host
        if self.headers.get_all('Host') != [host] or self.headers.get('Origin', origin) != origin:
            return self.reply(403, {})
        if self.command == 'GET' and self.path == '/':
            return self.reply(200, self.server.html)
        if self.headers.get('X-AMM-Community') != 'local':
            return self.reply(403, {})
        app = self.server.app
        if self.command == 'GET':
            if self.path == '/status':
                return self.reply(200, app.state())
            if self.path == '/records':
                return self.reply(200, app.snapshot())
        elif self.path in ('/update', '/forget', '/pause'):
            if (self.headers.get_all('Origin') != [origin]
                    or self.headers.get_content_type() != 'application/json'):
                return self.reply(403, {})
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 8192:
                return self.reply(413, {})
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                return self.reply(400, {})
            return self.reply(200, app.action(self.path, data))
        return self.reply(404, {})

    def do_GET(self):
        try:
            self.dispatch()
        except MarketError as exc:
            self.reply(400, {'error': str(exc)})
        except (ValueError, RecursionError):
            self.reply(400, {'error': '请求格式无效'})
        except (ConnectionError, TimeoutError):
            pass
        except Exception:
            self.reply(500, {'error': '本机操作失败，请检查数据库文件及目录权限'})

    do_POST = do_GET


class Server(ThreadingHTTPServer):
    def __init__(self, port, app):
        self.app = app
        self.html = page()
        super().__init__(('127.0.0.1', port), Handler)
        self.address = '127.0.0.1:' + str(self.server_port)

    def handle_error(self, request, client_address):
        # Never print user payloads or stack traces to the terminal.
        pass
