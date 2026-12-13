"""Test the loopback boundary without an internet connection or real credentials."""
from contextlib import closing
from datetime import datetime
from email.message import Message
import io
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from types import SimpleNamespace

from local_market import net, server, store, sync


class LocalTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.app = server.Local(self.home)
        self.host = '127.0.0.1:18763'
        self.base = {'Host': self.host, 'X-AMM-Community': 'local',
                     'Origin': 'http://' + self.host, 'Content-Type': 'application/json'}

    def call(self, path, method='GET', change=None, body=None):
        runner = server.Handler.__new__(server.Handler)
        runner.command, runner.path = method, path
        runner.server = SimpleNamespace(address=self.host, app=self.app, html=b'community')
        runner.headers = Message()
        data = json.dumps(body if body is not None else {}).encode()
        runner.rfile = io.BytesIO(data)
        for k, v in {**self.base, 'Content-Length': str(len(data)), **(change or {})}.items():
            if v is not None:
                runner.headers[k] = v
        result = []
        runner.reply = lambda *args: result.extend(args)
        runner.do_GET()
        return result

    def test_only_local_browser_can_use_endpoints(self):
        self.assertEqual(self.call('/'), [200, b'community'])
        self.assertEqual(self.call('/market.sqlite3')[0], 404)
        self.assertEqual(self.call('/status', change={'Host': 'example.org'})[0], 403)
        self.assertEqual(self.call('/records', change={'X-AMM-Community': None})[0], 403)
        for change in ({'Origin': None}, {'Origin': 'null'}, {'Origin': 'http://127.0.0.1:9000'},
                       {'Content-Type': 'text/plain'}, {'X-AMM-Community': None}):
            self.assertEqual(self.call('/update', 'POST', change)[0], 403)
        self.assertEqual(self.call('/update', 'POST', body={'x': 'x'*8300})[0], 413)
        self.assertEqual(self.call('/records')[1]['rows'], [])
        self.assertFalse(self.app.state()['configured'])

    def test_no_plain_token_in_db_or_status_and_no_overlapping_updates(self):
        token = 'only-a-test-marker-for-memory'
        data = dict(source='tushare', mode='list', codes='600519', token=token, years=1, auto=True)
        event, release, done = threading.Event(), threading.Event(), threading.Event()
        original = self.app.work

        def work(*args):
            try:
                original(*args)
            finally:
                done.set()

        def long_call(*args):
            event.set()
            release.wait(3)
            return {'current': False, 'issues': ['模拟错误']}

        with patch.object(self.app, 'work', work), patch.object(sync, 'synchronize', long_call):
            response = self.call('/update', 'POST', body=data)
            self.assertEqual(response[0], 200)
            self.assertNotIn(token, str(response))
            self.assertTrue(event.wait(2))
            self.assertEqual(self.call('/update', 'POST', body=data)[0], 400)
            self.assertEqual(self.call('/forget', 'POST')[0], 400)
            self.assertEqual(self.call('/status')[0], 200)
            release.set()
            self.assertTrue(done.wait(3))
        before = self.call('/status')[1]
        self.assertTrue(before['hasToken'])
        self.assertNotIn(token, str(before))
        self.assertNotIn(token, str(self.call('/records')))
        self.assertFalse(self.call('/pause', 'POST')[1]['config']['auto'])
        self.assertFalse(self.call('/forget', 'POST')[1]['hasToken'])
        self.assertFalse(server.Local(self.home).state()['hasToken'])
        self.assertNotIn(token.encode(), (self.home / 'market.sqlite3').read_bytes())
        self.assertEqual(self.call('/update', 'POST', body={**data, 'token': ''})[0], 400)

    def test_daily_slot_after_early_partial_manual_check(self):
        clock = datetime(2026, 12, 11, 18, 30, tzinfo=sync.CHINA)
        self.assertTrue(sync.due(dict(store.DEFAULT, auto=True), {
            'target': '20261211', 'started': '202612111700', 'current': False
        }, clock, None))

    def test_scheduler_only_runs_when_enabled(self):
        with patch.object(self.app, 'start') as start:
            self.app.tick()
            start.assert_not_called()
            with closing(store.open_db(self.home)) as db, db:
                store.write(db, 'config', dict(store.DEFAULT, auto=True))
            self.app.tick()
            start.assert_called_once()
            self.app.progress = 'busy'
            self.app.tick()
            start.assert_called_once()

    def test_network_rules(self):
        for host, payload in (('http://api.tushare.pro', {}), ('https://example.org', None),
                              ('https://web.ifzq.gtimg.cn', {'token': 'simulated'})):
            with self.assertRaises(net.MarketError):
                net.request_json(host, payload)
        self.assertIsNone(net.NoRedirect().redirect_request(None))
        with patch('urllib.request.build_opener', side_effect=OSError('privateTestString')):
            with self.assertRaises(net.MarketError) as exc:
                net.request_json('https://api.tushare.pro', {})
            self.assertNotIn('privateTestString', str(exc.exception))

    def test_only_loopback_build_gets_network_bridge(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, 'ROOT', Path(tmp) / 'local_market'):
            server.ROOT.mkdir()
            html = Path(tmp) / 'AMM-Community.html'
            html.write_text("<head>connect-src 'none'</head>ammLocal")
            (server.ROOT / 'bridge.js').write_text('testBridge')
            self.assertIn(b"<script>testBridge</script>", server.page())
            self.assertIn(b"connect-src 'self'", server.page())
            self.assertNotIn('testBridge', html.read_text())
            html.write_text('<head></head>')
            with self.assertRaises(net.MarketError):
                server.page()
