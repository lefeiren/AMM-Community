# AMM 社区版 · 你的 A 股复盘地图

**简体中文** · [English](README.en.md)　｜　[下载完整目录 ZIP](https://github.com/lefeiren/AMM-Community/archive/refs/heads/main.zip) · [本地行情指南](docs/LOCAL.md) · [CSV 数据字典](docs/DATA.md)

AMM（ASHARE MARKET MAP）是运行在自己电脑上的 A 股复盘看板。你可以从云图找到异动板块，点进个股查看 K 线，再把它与行业指数、大盘放到同一条时间轴上，看看这轮涨跌从哪里开始。

**0.2.0**　中文界面 · 离线演示 · CSV 导入 · 腾讯行情 · 个人 Tushare · 本地 SQLite

**[访问 AMM 正式网站](https://astockdata-amm.com/)**　｜　在 X 上联系我 · [@lefeiren129](https://x.com/lefeiren129)

![AMM 全市场云图，按行业分组的 144 只模拟个股](docs/market.png)

## 第一次打开

将 [ZIP](https://github.com/lefeiren/AMM-Community/archive/refs/heads/main.zip) **完整解压**。选下面任意一种方式开始。两种方式都不需要注册 AMM 账号。

| 想做什么 | 打开方式 | 所需环境 |
| --- | --- | --- |
| 先试一遍，或分析自己的 CSV | 双击 `AMM-Community.html` | 现代浏览器，无需安装软件 |
| 获取真实日线并每天更新 | macOS 双击 `启动社区版.command`，Windows 双击 `Start-AMM.bat` | Python 3.9 及以上，系统自带 SQLite 模块即可 |
| 从终端启动本地服务 | 在解压目录运行 `python3 -B -m local_market`，Windows 用 `py -3 -B -m local_market` | Python 3.9 及以上，适用于 Linux、macOS 和 Windows |

**第一次复盘**　点「进入看板」，在云图中选一只股票。切到周线看趋势，再点「走势对照」和指数一起看。截图和初始演示中的 144 只股票、12 个行业及行情均为程序生成。想试导入，可选择 [examples/example.csv](examples/example.csv)。

**真实行情**　用启动脚本打开本机服务后，点击「获取真实行情」。先保留预设列表，或输入 `600519 000001.SZ 000001.SH`，再点「保存并更新」。这里的 `000001.SZ` 是平安银行，`000001.SH` 是上证指数。右上角可以查看来源、日期和更新情况。

![本机服务首页，尚未发出行情请求时显示模拟数据](docs/preview.png)

## 选择数据来源

| 来源 | 可用范围 | 需要留意 |
| --- | --- | --- |
| 腾讯行情 | 沪深自选股票和 8 个指定指数 | 免密钥，接口没有行业分类，首页按个股展示 |
| 个人 Tushare | 沪深北自选股票和指定指数，另有全市场个股模式 | 使用自己的 Token。指数、名称和行业取决于账号权限。全市场展示最近 20 个实际有行情的日期 |
| CSV | 个股、板块、指数、ETF 及宏观记录 | UTF-8，最多 32 MiB、20 万行。字段、单位和最小示例见[数据字典](docs/DATA.md) |

- **行情口径**　两个在线来源均获取未复权收盘日线。自选合计最多 100 个标的，支持近 1、2、5 年。除权除息会影响收益和指标。这里不提供盘中实时报价。
- **覆盖范围**　云图和榜单只统计当前数据集。先看最新日期和实际有行情的数量。资金流、涨跌停价、ETF 份额、宏观指标等需要相应字段。缺失值留空，演示数据不会混入真实行情。
- **自动更新**　首次保存时可选择开启。北京时间周一至周五 18:30 检查，未到齐时 21:30 再查一次。网页可关闭，请保持本机服务运行。错过后下次启动补查。可在「管理数据」中暂停。
- **本地保存**　日线和配置存入个人主目录的 `.amm-community/market.sqlite3`。服务仅监听本机，默认地址为 `127.0.0.1:18763`。页面输入的 Token 仅保留在本次服务进程中。重启时可通过 `AMM_TUSHARE_TOKEN` 提供，详见[个人密钥和定时更新](docs/LOCAL.md)。导入的 CSV 和画线仅在当前页面生效。

## 六个复盘视图

| 页面 | 能回答的问题 |
| --- | --- |
| 全市场云图 | 哪些行业在涨？按市值、成交额或等面积切换后，哪些股票更突出？ |
| 个股指标 | 日、周、月、季、年线的趋势是否一致？可以叠加 7 条均线、成交量、MACD、RSI 和手绘标注。 |
| 榜单与情绪 | 涨跌、资金流入流出前 100 名是谁？上涨占比和涨跌停家数如何变化？ |
| 走势对照 | 最多 30 个标的，从共同起点 100 出发，谁跑赢了指数？悬停可读原价或点位。 |
| 宏观与资金 | ETF 估算净申赎、融资融券余额、利率和汇率，与指数变化如何对应？ |
| 策略研究 | 调整均线上穿、收盘新高两个教学示例的窗口、持有期和费用，历史信号结果有何变化？ |

![个股指标页，使用模拟日线显示均线、成交量、MACD 和 RSI](docs/charts.png)

社区版独立运行，不连接 AMM 正式站，没有线上账号、生产数据库、专有策略或交易执行功能。研究示例按独立信号统计，未模拟完整组合和成交过程，仅供学习。

## 从源码构建与验证

仓库已附离线页。只有重新构建前端时才需要 Node.js，建议使用 22.12 以上的 22.x 或 24.x。在仓库根目录运行以下命令。

```sh
npm ci --ignore-scripts
npm run check
python3 -B -m unittest discover -s tests
python3 -B -m local_market
```

`npm run check` 会运行前端测试、生成 `dist/index.html` 并检查离线依赖和外部连接。本机服务优先使用该构建文件。根目录的 `index.html` 是开发入口，双击体验请选 `AMM-Community.html`。Python 测试只使用模拟响应和临时数据库。

发现问题可在 [Issues](https://github.com/lefeiren/AMM-Community/issues) 写明系统、版本、复现步骤和预期结果。请用模拟数据复现，移除 Token、个人资料和本机数据库。

## 权利与第三方组件

本仓库公开展示 AMM 社区版源码，权利人暂未对自有代码授予额外使用许可。第三方组件保留各自的许可和署名，详见 [NOTICE](NOTICE) 与 [licenses](licenses/)。行情数据的访问与使用受各数据提供方的条款约束。

TradingView Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc. · [TradingView](https://www.tradingview.com/)
