# AMM Community · A market map for China A-shares

[简体中文](README.md) · **English**　|　[Download ZIP](https://github.com/lefeiren/AMM-Community/archive/refs/heads/main.zip) · [Local data guide](docs/LOCAL.en.md) · [CSV reference](docs/DATA.en.md)

AMM (ASHARE MARKET MAP) is a desktop browser dashboard for reviewing China’s A-share market. Start with a sector on the heatmap, open a stock’s candlestick chart, then compare it with a sector index and the broader market on the same timeline.

**0.2.0**　Chinese interface · Offline demo · CSV import · Tencent · Personal Tushare access · Local SQLite

**[Visit the official AMM website](https://astockdata-amm.com/)**　|　Contact me on X · [@lefeiren129](https://x.com/lefeiren129)

**Free for personal use. Commercial use requires prior written permission.** [Read the license](LICENSE) · [Request permission](https://x.com/lefeiren129)

![AMM heatmap with 144 simulated stocks grouped by sector](docs/market.png)

## Start here

[Download the ZIP](https://github.com/lefeiren/AMM-Community/archive/refs/heads/main.zip) and **extract the entire folder**. Choose either the offline page or the local service. Both work without an AMM account. The interface is in Simplified Chinese. The guides include the Chinese labels you will see on screen.

| Goal | What to open | Requirements |
| --- | --- | --- |
| Explore the demo or import a CSV | Double-click `AMM-Community.html` | A modern browser |
| Save daily prices and schedule updates | On macOS, double-click `启动社区版.command`. On Windows, double-click `Start-AMM.bat` | Python 3.9+ with its standard SQLite module |
| Start the same service in a terminal | In the extracted folder, run `python3 -B -m local_market`. On Windows use `py -3 -B -m local_market` | Python 3.9+ on Linux, macOS or Windows |

**Explore the demo.** Click **进入看板** (Open dashboard), pick a stock on the heatmap and switch to **周线** (Weekly). Select **走势对照** (Compare) to add a benchmark. The screenshots and demo use synthetic data for 144 stocks across 12 sectors. To try an import, open [examples/example.csv](examples/example.csv) from the data dialog.

**Get market data.** Launch the local service and choose **获取真实行情** (Get market data). Keep the initial watchlist or enter `600519 000001.SZ 000001.SH`, then click **保存并更新** (Save and update). The exchange suffix distinguishes Ping An Bank (`000001.SZ`) from the SSE Composite Index (`000001.SH`). Click the data badge at the top right to check the source, date and coverage.

![Local service home screen showing simulated prices before the first download](docs/preview.png)

## Choose a data source

| Source | Coverage | Details |
| --- | --- | --- |
| Tencent | Shanghai and Shenzhen stocks plus eight supported indices | No key required. The feed lacks sector labels, so the homepage map shows individual stocks. |
| Personal Tushare account | Shanghai, Shenzhen and Beijing stocks, selected indices and a separate market-wide stock view | Bring your own token. Index, name and industry data depend on account access. The market-wide view shows up to the latest 20 dates with data. |
| CSV | Stocks, sectors, indices, ETFs and macroeconomic series | UTF-8, up to 32 MiB and 200,000 rows. See the [field definitions and sample](docs/DATA.en.md). |

- **Prices.** Both online sources provide unadjusted end-of-day bars. Select up to 100 instruments for 1, 2 or 5 years of history. Corporate actions can affect returns and indicators. Intraday quotes are outside the scope of this edition.
- **Coverage.** The heatmap and rankings reflect only the loaded dataset. Check the most recent date and how many instruments have quotes for that day. Money flows, daily price limits, ETF shares and macroeconomic series require their own fields. Missing values stay blank. Downloaded prices and synthetic examples are kept separate.
- **Updates.** Enable automatic updates when saving your settings. The local service checks on weekdays at 18:30 Beijing time (UTC+8) and retries incomplete runs at 21:30. You can close the browser. Keep the service running, or let it catch up on restart. Use **管理数据** (Manage data) to pause updates.
- **Storage.** Prices and settings live in `.amm-community/market.sqlite3` under your home directory. The service only listens on the local machine, at `127.0.0.1:18763` by default. A token entered in the UI stays in service memory until cleared or the process exits. See the [local data guide](docs/LOCAL.en.md) for `AMM_TUSHARE_TOKEN` and scheduling. CSV imports and drawings last only in the current page.

## Six views

| View | What to look for |
| --- | --- |
| 全市场云图 · Market heatmap | See which sectors rose. Switch between market cap, turnover and equal area to see how the picture changes. |
| 个股指标 · Charts | Review daily, weekly, monthly, quarterly and yearly candles with seven moving averages, volume, MACD, RSI and drawing tools. |
| 榜单与情绪 · Rankings and sentiment | Explore the top 100 gainers, losers, inflows and outflows, the share of advancing stocks and price-limit counts. |
| 走势对照 · Comparison | Compare up to 30 instruments from a common base of 100. Hover to read the original price or index level. |
| 宏观与资金 · Macro and flows | Compare estimated ETF flows, margin financing, securities lending, rates and FX with indices on a shared timeline. |
| 策略研究 · Research | Change lookback periods, holding time and fees in two educational examples covering moving-average crossovers and closing highs. |

![Candlestick chart, moving averages, volume, MACD and RSI using simulated data](docs/charts.png)

Community runs independently of the hosted AMM service. It contains no hosted accounts, production databases, proprietary strategies or trade execution. The research examples evaluate individual historical signals for educational purposes. They do not simulate a complete portfolio or actual fills.

## Build and verify

The offline page is included. Rebuilding the frontend requires Node.js 22.x from 22.12 onward, or 24.x. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm run check
python3 -B -m unittest discover -s tests
python3 -B -m local_market
```

`npm run check` runs frontend tests, builds `dist/index.html` and checks the offline bundle for unexpected dependencies and network access. The local service prefers the built file when present. The root `index.html` is the development entry point. For the offline demo, open `AMM-Community.html`. Python tests use simulated responses and temporary databases.

To report a problem, include your operating system, version, steps to reproduce and expected result in [Issues](https://github.com/lefeiren/AMM-Community/issues). Use synthetic examples and keep tokens, personal details and local databases out of reports.

## Personal use and commercial licensing

AMM Community is source-available under the custom [AMM Community Personal Use License](LICENSE).

| Use case | Permission |
| --- | --- |
| Run or modify AMM on your computer, connect data you have the right to use and research your own investments | Free for personal use. Returns on your own invested funds do not by themselves count as commercial use. |
| View or fork the repository on GitHub and submit pull requests to this project | Allowed. Read Section 4 before contributing and check that you have the right to submit your changes. |
| Use AMM for internal business operations, client projects, paid analysis, subscriptions, advertising revenue or commercial software | Prior written permission required. |
| Host a website or API for others, or redistribute, rebrand and publish, or resell the original or modified software | Prior written permission required even if you charge nothing, except for activities covered by Section 4. |

To request permission, contact [@lefeiren129 on X](https://x.com/lefeiren129). Describe who will use AMM, the intended use, deployment and any fees. Please also ask before any other use beyond personal use. The [full license](LICENSE) governs.

Third-party components retain their own licenses and attributions. See [NOTICE](NOTICE) and [licenses](licenses/). The software license grants no rights to third-party market data or APIs. Each provider’s terms apply.

TradingView Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc. · [TradingView](https://www.tradingview.com/)
