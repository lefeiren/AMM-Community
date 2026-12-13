[简体中文](LOCAL.md) · [English](LOCAL.en.md) · [Home](../README.en.md)

# Download and update daily prices on your computer

The AMM Community interface is in Chinese. This guide gives the Chinese labels alongside their English meanings.

## First download

Extract the full ZIP from the repository. You need Python 3.9 or later with working HTTPS certificates. The prebuilt package needs no extra Python packages, database server, Node.js or Docker. If you only want the offline demo, open `AMM-Community.html` directly. It runs without Python.

1. On macOS, double-click **启动社区版.command**. On Windows, double-click **Start-AMM.bat**. You can also open a terminal in the extracted folder and run `python3 -B -m local_market` on macOS or Linux, or `py -3 -B -m local_market` on Windows.
2. Your browser opens [AMM on this computer](http://127.0.0.1:18763/). If the port is busy, add `--port 0` to the launch command. The terminal shows the new address. The service listens only on this computer. Keep it private and avoid port forwarding or external proxies.
3. The first screen shows simulated data. Click **获取真实行情** (Get market data) and choose **腾讯行情 · 免密钥** (Tencent, no key required). Keep the sample watchlist or enter a few stock codes. Use the index buttons to add benchmarks.
4. Click **保存并更新** (Save and update). AMM makes its first market data request when you save. It remembers your selection the next time you start the service.
5. Leave the dialog open to see the dashboard switch to downloaded prices once the target date is covered. If data is incomplete, expand **查看更新情况** (View update details) when available. Click **查看已存行情** (View saved prices) to use the records already on disk. Check the latest date and the number of instruments with prices for that date. If there are no records, the demo label stays visible.

Click the badge at the top right to reopen **本地数据** (Local data). Choose **CSV 与演示** (CSV and demo) to load [your own CSV](DATA.en.md) or restore the demo. Imports and drawings last only in the current tab. Switching datasets clears drawings. Reloading the page restores the local prices or the demo.

## Choose your coverage

| Source and mode | Coverage | How it works |
| --- | --- | --- |
| 腾讯行情 · Tencent | Choose 1–100 stocks and indices in total. Supports Shanghai and Shenzhen stocks and eight indices. | Tencent controls availability, history and request limits. The homepage map shows individual stocks because this feed lacks sector labels. |
| 个人 Tushare → 自选股票与指数 · Personal watchlist | Choose 1–100 stocks and indices in total. Supports Shanghai, Shenzhen and Beijing stocks and the same eight indices. | Uses your account's access to [daily](https://tushare.pro/document/2?doc_id=27) and [index_daily](https://tushare.pro/document/2?doc_id=95). |
| 个人 Tushare → 全市场个股 · Market-wide stocks | Stocks only, up to the latest 20 dates with data | Queries `daily` by date, looking back up to 60 calendar days. Coverage depends on the rows returned. AMM rejects a batch if the response indicates more pages or contains 6,000 or more rows. |

For a watchlist, choose 1, 2 or 5 years under **历史窗口** (History). The earliest available date depends on the listing date and provider. Enter six-digit stock codes separated by spaces or commas. For example, `000001` means Ping An Bank and `000001.SH` means the SSE Composite Index. The index buttons help avoid ambiguity. AMM saves instruments independently, so an access error for one does not discard the others. Three consecutive request failures stop the run. You can try again later.

Both providers supply unadjusted end-of-day prices. AMM skips the current session while trading is still in progress. Stocks are quoted in yuan and indices in points. Volume is in lots (手) and turnover in units of 100 million yuan (亿元). Dividends and other corporate actions can affect returns, indicators and research results.

Tushare uses [stock_basic](https://tushare.pro/document/2?doc_id=25) for current names and sectors when available. With limited access, you may see only codes and **未分类** (Unclassified). Current labels cannot establish historical sector membership. Missing fields such as market cap, fund flows, adjustment factors, price limits, ETF units and macro data stay empty. You can view those fields separately by [importing a CSV](DATA.en.md).

## Automatic updates

The first setup screen has automatic updates checked. The schedule starts when you click **保存并更新**. Clear the checkbox before saving or click **暂停自动更新** (Pause automatic updates) later. All times use Beijing time (UTC+8).

- **Schedule.** The service checks local status every 45 seconds. On weekdays it checks for updates at 18:30 and retries once at 21:30 if coverage is incomplete. On weekends and after a restart, it checks for missed weekday runs. AMM uses weekdays as a guide. Holidays and trading suspensions can leave gaps.
- **Manual updates.** Before 16:30 on weekdays, the target is the previous weekday. From 16:30 onward it is today. On weekends the target is Friday.
- **Watchlists.** The first download covers the selected window. Later updates generally start seven calendar days before each instrument's most recent saved bar and continue through the target date.
- **Market-wide updates.** AMM rechecks the two most recent dates with data and looks for missing dates in the window. If a new batch omits a previously saved stock for that date, AMM keeps the earlier batch.
- **Earlier corrections.** Check **本次重新检查整个历史窗口** (Recheck the full history window this time). AMM keeps one row per provider, code and date. Changing the display window leaves older data on disk.

Keep the terminal service running. You can close the browser. Press Ctrl+C in the terminal to stop the service. Updates pause during sleep or while the service is stopped. The next check runs after wake or restart. If a dashboard is already open, an update notice lets you choose when to reload saved prices and clear your drawings. AMM installs no background daemon, startup item or system task.

### Run a single update

After saving your settings, you can use your operating system's scheduler without a browser or a running AMM service. Set the working directory to the extracted folder and run the following command. On Windows, replace `python3` with `py -3`.

```sh
python3 -B -m local_market --once
```

This counts as a manual update even when automatic updates are paused in the interface. Use only one scheduler. Exit code `0` means AMM received target-date data with no known issues, `2` means the update was incomplete and `1` means the command failed.

## Tokens and local files

- Choose **个人 Tushare** (Personal Tushare) and enter your own token. Your account permissions apply. See [Tushare's HTTPS guide](https://tushare.pro/document/1?doc_id=130). The local service uses the token only for Tushare requests. It never sends it back to the interface or stores it in the database. Click **清除本次密钥** (Clear session token) to stop using it in the current process.
- Enter the token again after restarting, or use a credential manager to supply `AMM_TUSHARE_TOKEN` when launching the process. Each process, including `--once`, reads the variable at startup if present. Without a token you can still view saved prices, and automatic Tushare updates wait for a token. Keep tokens out of source files, launch scripts and command lines. AMM does not load configuration files from other projects.
- AMM stores prices and settings in `.amm-community/market.sqlite3` under your home directory, separate from the program. Set `AMM_COMMUNITY_HOME` to choose another data directory. Stop the service before copying the directory for backup. Keep the backup private because it includes your watchlist.
- Run AMM on a trusted personal computer. It has no multi-user login. Programs that can reach the local service may be able to read prices or trigger updates. Follow each provider's access and data-use terms.
