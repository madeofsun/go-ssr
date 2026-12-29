# Dashboard route delivery

[go-ssr](../../README.md) / [Documentation](../README.md) / [Performance](../README.md#performance)

The browser benchmark compares the same native dashboard under
[`importMode: 'async'` and `importMode: 'sync'`](../vue/routing.md#route-delivery).
Each build serves the same in-memory portfolio.

## Large dashboard

The larger run used the dashboard with navigation loaders, a shared layout,
account services, error recovery and independent comparison widgets at
`b56ee81`. The [fixture](../../samples/dashboard/platform/route-fixture.mjs)
splits the original holdings into 20 sets of symbols, preserving the total
balance. Overview and Holdings each show 160 rows, Watchlist shows 80 and
Transactions shows 60. Each navigation verifies the row count after hydration.
The benchmark exercises the default views with the comparison and dialogs closed.

| Route | Async bytes | Sync bytes | Async hydration median (range), ms | Sync hydration median (range), ms |
| --- | ---: | ---: | ---: | ---: |
| Overview | 546,211 | 539,633 | 573.6 (560.7–576.1) | 536.3 (533.4–542.5) |
| Holdings | 532,855 | 527,470 | 557.8 (555.4–567.8) | 523.9 (522.2–525.9) |
| Transactions | 336,443 | 340,605 | 324.9 (322.9–331.5) | 316.1 (314.0–323.5) |
| Watchlist | 428,475 | 423,088 | 477.7 (472.9–483.8) | 442.6 (436.5–449.8) |

All 56 cold navigations passed. Sync had lower median hydration times on
all four routes. Transactions saved 4,162 bytes with async imports but
requested five JS or CSS files instead of two. Other async routes requested
seven and transferred 5,385 to 6,578 more bytes. The browser never fetched
the dialog bundle. Repeated byte totals were identical for each route and mode.

These timings include transfer, script execution and mounting. The shared
host had an initial one-minute load average of 6.98 on eight logical CPUs.
Both builds used the network limits below. The run does not isolate a CPU
or network bottleneck, warm visits or time spent fetching portfolio data.

## Earlier eight-position dashboard

The original measurement used an earlier build. Both the code and data
changed, so the two tables cannot separate the effects of portfolio size
from the effects of the new application features.

Sync imports had lower median hydration times on all four routes in this run.
The timing ranges overlapped for every route. Async imports saved 5,204 bytes
on Transactions by skipping the asset ledger's JS and CSS. They transferred
4,142 to 5,439 more bytes on the other routes.

| Route | Async bytes | Sync bytes | Async hydration median (range), ms | Sync hydration median (range), ms |
| --- | ---: | ---: | ---: | ---: |
| Overview | 235,693 | 230,254 | 274.1 (266.2–432.8) | 260.2 (258.0–266.9) |
| Holdings | 222,275 | 218,100 | 279.4 (271.5–327.1) | 275.1 (248.2–303.8) |
| Transactions | 203,156 | 208,360 | 256.1 (255.0–257.7) | 254.8 (252.1–265.4) |
| Watchlist | 217,038 | 212,896 | 275.7 (259.1–316.7) | 256.7 (250.8–262.1) |

All 56 navigations passed the response, asset and hydration checks.
Byte totals were identical across repetitions for each route and mode.
Async requested seven JS or CSS files for Transactions and nine for each
other page. Sync requested two per page. Both fetched the font. Neither
mode fetched the dedicated dialog JS or CSS while the dialog was closed.

These results cover cold navigations on a shared Apple M1 Pro host with
eight logical CPUs, macOS arm64, Chromium 159.0.8154.113, Go 1.27.5,
Node 26.15.1 and Vite 8.4.5.

## Reproduce the comparison

Run these commands from the workspace root with Chromium installed for
Playwright or Chrome available on the host.

```sh
npm run generate:dashboard
node samples/portfolio-service/platform/generate.mjs
GOMAXPROCS=3 NODE_ENV=production ROUTE_COPIES=20 ROUTE_TRACE=dist/route-network.json \
  node samples/dashboard/platform/measure-route-assets.mjs
```

Omit `ROUTE_COPIES` to run the current dashboard with the default dataset.
The runner accepts 1 through 100 copies and leaves the sample database alone.

The [runner](../../samples/dashboard/platform/measure-route-assets.mjs) builds
both production clients and embeds each in a separate Go binary. Each route
gets seven fresh browser contexts per mode, alternating which mode goes first.
Chromium emulates 40 ms network latency, 10 Mbit/s download, and 5 Mbit/s
upload on loopback. CPU runs at host speed.

The byte count sums the encoded HTTP response bodies for the document and
its initial same-origin resources, including CSS, JavaScript, and fonts.
Hydration time runs from navigation start to Vue mounting the server-rendered
document and reusing its heading node. The runner checks HTTP status and
hydration errors, and records the browser request initiator for each resource.
`ROUTE_TRACE` saves per-navigation measurements and request paths as JSON.
