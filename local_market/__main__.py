"""Run from the extracted AMM Community folder with python3 -B -m local_market."""
import argparse
from contextlib import closing
import os
from pathlib import Path
import sys
import threading
import webbrowser

from .net import MarketError
from .server import Local, Server
from .store import open_db, read
from .sync import run


def main():
    parser = argparse.ArgumentParser(description='AMM 社区版本地行情库')
    parser.add_argument('--port', type=int, default=18763, help='本机端口，0 为随机空闲端口')
    parser.add_argument('--no-browser', action='store_true', help='不打开浏览器')
    parser.add_argument('--once', action='store_true', help='使用已保存配置更新一次并退出')
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error('端口范围为 0 至 65535')
    if os.name == 'posix':
        os.umask(0o077)
    home = Path(os.getenv('AMM_COMMUNITY_HOME') or Path.home() / '.amm-community').expanduser()
    app = Local(home, os.getenv('AMM_TUSHARE_TOKEN', ''))
    if args.once:
        with closing(open_db(home)) as db:
            config = read(db, 'config')
        if not config:
            raise MarketError('请先启动本机页面，并点击一次「保存并更新」')
        report = run(home, app.token, print, config)
        print(f"目标 {report['target']} · 本轮最新 {report['latest'] or '无'} · 收到 {report['received']} 条")
        for issue in report['issues']:
            print(issue)
        return 0 if report['current'] else 2

    with Server(args.port, app) as httpd:
        url = 'http://' + httpd.address + '/'
        print('AMM 社区版 · 本机地址 ' + url, flush=True)
        print('保持此窗口运行即可定时更新。按 Ctrl+C 退出服务。', flush=True)
        stopped = threading.Event()

        def schedule():
            while not stopped.is_set():
                try:
                    app.tick()
                except Exception:
                    app.error = '自动检查失败，请确认本机数据库可用'
                stopped.wait(45)

        threading.Thread(target=schedule, daemon=True).start()
        if not args.no_browser:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('已退出社区版本地服务')
        finally:
            stopped.set()
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except MarketError as exc:
        sys.exit(str(exc))
    except OSError:
        sys.exit('启动失败，请检查本机目录权限或端口占用，可用 --port 0 重试')
    except Exception:
        sys.exit('服务异常，请检查解压是否完整、Python 版本和本地数据库')
