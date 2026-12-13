[简体中文](DATA.md) · [English](DATA.en.md) · [Home](../README.en.md)

# Import your own data

This guide covers offline CSV imports and how AMM calculates the values you see. For daily downloads, see [Local prices and automatic updates](LOCAL.en.md).

The interface is in Chinese. In the offline demo, click **导入数据** (Import data). If you launched the local service, click the top-right data badge and select **CSV 与演示** (CSV and demo). Click **下载示例 CSV** (Download sample CSV) for a template or **选择 CSV** (Choose CSV) to import a file.

Keep a working copy outside the program folder. AMM reads the file in the current browser tab and leaves the original untouched. A successful import replaces the displayed dataset and clears chart drawings. Reloading the page restores the demo or saved local prices.

## A minimal example

One file can hold multiple instruments and record types under one header. Try this file to see three daily candlesticks and two daily price changes.

```csv
code,name,date,open,high,low,close
SIM001,星屿光电,2024-02-27,10.00,10.30,9.90,10.20
SIM001,星屿光电,2024-02-28,10.25,10.40,10.00,10.10
SIM001,星屿光电,2024-02-29,10.12,10.35,9.99,10.25
```

Without market cap data, the map defaults to equal areas. Moving averages need more history. To compare this stock with an index, add a `kind` column, mark the stock rows as `stock` and add `index` rows to the same file. See the [multi-instrument example](../examples/example.csv).

## CSV format

- Use UTF-8 with an optional byte order mark (BOM) and commas as separators. Enclose fields in double quotes if needed. Double any quote inside a quoted field. Each record must fit on one line.
- Use the exact column names below, in any order. The importer rejects unknown and duplicate headers. Limits are 32 MiB, 200,000 data rows and 10,000 instruments.
- Keep codes as text to preserve leading zeros. Use one price row per `kind`, `code` and date. Keep each instrument's name and sector constant. AMM groups stocks under one sector label for the entire file and keeps those groups separate from imported sector indices.
- Leave missing values blank. Use decimal numbers without thousands separators, percent signs or scientific notation. Reserve zero for actual zero values. Prices must be positive, and the daily range must include both the open and the close. Prefer unadjusted prices with matching adjustment factors.
- Use a common trading calendar, currency and set of units. AMM sorts records and checks dates, duplicates and price consistency. It cannot verify the source or detect a trading day absent from every price series.
- Include at least one price instrument. A `market` row needs a date and at least one of `finance`, `short`, `rate` or `fx`. Combine all macro values for a date into one row. Choose the date you want plotted. AMM does not infer publication dates.

| Column | Meaning and units | Required for |
| --- | --- | --- |
| `kind` | `stock` for stocks, `board` for sector indices, `index` for market indices, `etf` for ETFs, `market` for macro data | Defaults to `stock` |
| `code` | Up to 24 ASCII letters, digits, periods, hyphens or underscores. Start with a letter or digit. AMM converts letters to uppercase. | Price rows |
| `name` | Instrument name, up to 50 characters | Price rows |
| `sector` | Sector label, up to 50 characters | Optional, defaults to **未分类** (Unclassified) |
| `date` | `YYYY-MM-DD` or `YYYYMMDD` | Every row |
| `open`, `high`, `low`, `close` | Daily prices in yuan for stocks and ETFs or points for indices | Price rows |
| `volume` | Trading volume in lots (手) | Volume chart |
| `amount`, `cap` | Turnover and total market cap, each in 100 million yuan (亿元) | Map sizing and market cap weighting |
| `adj_factor` | Positive adjustment factor for a stock or ETF | Adjusted prices |
| `flow` | Daily net inflow in 100 million yuan. Negative values indicate outflows. | Fund flow rankings |
| `limit_up`, `limit_down` | Actual upper and lower price limits for the day in yuan | Limit counts and corresponding research filters |
| `shares`, `nav` | ETF units outstanding in hundreds of millions (亿份) and that day's net asset value per unit in yuan | Estimated ETF flows |
| `finance`, `short` | Outstanding margin financing and securities lending balances, each in 100 million yuan | Optional on `market` rows |
| `rate`, `fx` | Interest rate as a percentage, e.g. `2.5` for 2.5%. Use the same currency pair throughout for exchange rates. | Optional on `market` rows |

## Reading the charts

### Dates and returns

AMM combines all distinct price dates into one calendar. The daily return uses the previous date on that calendar. An N-day return uses the close N dates back. **年初至今** (Year to date) needs a price on the last available date of the previous calendar year. Without that reference, the return stays blank. **全部可用** (All available) starts at the instrument's first record, which may be later than its listing date.

**走势对照** (Compare trends) sets every selected instrument to 100 on the first date in the range with a valid price for all of them. Hover for original closing prices or index levels.

### Prices and indicators

Stock and ETF returns use price multiplied by the adjustment factor. If the entire series lacks factors, AMM uses raw prices. Gaps in a partially populated factor series stay blank.

In **个股指标** (Price charts and indicators), **前复权** scales historical prices by each day's factor divided by the last valid factor. **不复权** (Unadjusted) changes only the candlestick view. Weeks begin on Monday. Months, quarters and years follow calendar boundaries. AMM aggregates actual bars and leaves absent sessions out of the indicator calculations.

- Moving averages use 5, 10, 20, 30, 60, 120 and 250 periods.
- MACD uses 12, 26 and 9 periods.
- RSI uses 6, 12 and 24 periods.

### Market map and breadth

In **全市场云图** (Market map), red means a gain, green means a loss and gray means flat or missing. Sector colors reflect returns weighted by positive market caps on the latest price date. If no stock in a sector has a positive market cap, AMM gives equal weight to known returns. Sizing by market cap or turnover hides stocks whose chosen weight is missing or zero. Select **等面积** (Equal area) to see them.

**榜单与情绪** (Rankings and sentiment) calculates the share of advancing stocks among stocks with known returns. A stock counts as closing at a price limit only if you provided that limit and the close equals it. Flow rankings use your `flow` values. Use one consistent definition of net inflow throughout.

### ETF flows

In **宏观与资金** (Macro and fund flows), AMM estimates daily net ETF flows by multiplying the change in units outstanding since the previous price date by the current NAV per unit. The result is in 100 million yuan. A missing unit count on either date or missing current NAV breaks the line. The cumulative series resumes by adding only known flows. The estimate ignores unit splits and cannot identify changes in any particular institution's holdings.

### Research examples

**策略研究** (Strategy research) evaluates individual historical signals for one stock. Signals can overlap. Changing parameters recalculates the results.

- **均线上穿** (Moving average crossover) triggers when the fast average moves above the slow average after being at or below it on the previous date.
- **收盘新高** (New closing high) triggers when the close exceeds every close in the preceding N dates.

A signal at the close on D0 uses the next day's open (D1) as the reference entry. With a holding period of H trading days, the reference exit is the close on D1 + H. For example, H = 1 means entry at the D1 open and exit at the D2 close.

```text
net return = exit price × (1 − fee) / [entry price × (1 + fee)] − 1
```

Fees apply on each side. A setting of 10 basis points means 0.1% per side. The mean net return and share of positive returns include only calculable signals. AMM flags pending signals, missing prices, zero volume on entry or exit, an entry open at the upper limit and an exit close at the lower limit. Missing volume or limit fields prevent the corresponding checks.

These examples do not simulate order queues, slippage, delayed exits, available liquidity or portfolio allocations. The results describe historical signals and cannot establish live trading performance.

## For developers

Convert data you have permission to use into the fields above in your own environment. Start with CSV import. For a custom adapter, pass an array of records or a synchronous generator to `dataset(records)` in [src/data.js](../src/data.js) and pass the result to the view. Keep keys out of frontend code and personal files out of source, test and demo directories.
