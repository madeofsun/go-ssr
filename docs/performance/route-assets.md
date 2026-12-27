# Dashboard route delivery

[go-ssr](../../README.md) / [Documentation](../README.md) / [Performance](../README.md#performance)

The browser benchmark compares the same native dashboard under
[`importMode: 'async'` and `importMode: 'sync'`](../vue/routing.md#route-delivery).
Each build serves the same in-memory eight-position portfolio.

## Results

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
GOMAXPROCS=3 NODE_ENV=production ROUTE_TRACE=dist/route-network.json \
  node samples/dashboard/platform/measure-route-assets.mjs
```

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
