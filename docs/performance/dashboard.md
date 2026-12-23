# Dashboard SSR benchmark

[go-ssr](../../README.md) / [Documentation](../README.md) / [Performance](../README.md#performance)

## Dashboard results

The [dashboard example](../samples/dashboard.md) provides four routes with different amounts of HTML and state.
The table shows median throughput and p95 latency across three rounds on an Apple M1 Pro
with eight logical CPUs, macOS arm64, Go 1.27.5 and Node 26.15.1. One Go process
with `GOMAXPROCS=4` and one Node process took turns serving the same pages.
The runner verified byte-for-byte identical responses before timing each route.
These figures describe a local production build with in-memory fixtures.
They exclude the portfolio service and browser work.

| Page | Connections | Go req/s | Node req/s | Go p95 | Node p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Overview | 1 | 5,422 | 405 | 0.262 ms | 4.902 ms |
| Overview | 4 | 13,490 | 459 | 0.562 ms | 14.978 ms |
| Overview | 16 | 13,650 | 439 | 2.919 ms | 55.888 ms |
| Overview | 64 | 15,455 | 478 | 17.963 ms | 127.693 ms |
| Holdings | 1 | 6,907 | 519 | 0.199 ms | 4.269 ms |
| Holdings | 4 | 17,785 | 605 | 0.434 ms | 12.005 ms |
| Holdings | 16 | 21,729 | 593 | 1.691 ms | 45.729 ms |
| Holdings | 64 | 20,360 | 603 | 12.617 ms | 108.416 ms |
| Watchlist | 1 | 6,946 | 604 | 0.213 ms | 3.786 ms |
| Watchlist | 4 | 18,616 | 712 | 0.412 ms | 10.776 ms |
| Watchlist | 16 | 21,860 | 693 | 1.708 ms | 40.017 ms |
| Watchlist | 64 | 21,615 | 710 | 11.885 ms | 93.242 ms |
| Transactions | 1 | 7,182 | 691 | 0.221 ms | 3.458 ms |
| Transactions | 4 | 18,391 | 901 | 0.419 ms | 8.934 ms |
| Transactions | 16 | 20,735 | 873 | 1.836 ms | 32.090 ms |
| Transactions | 64 | 22,495 | 922 | 11.320 ms | 84.295 ms |

The Go and Node processes can use different amounts of CPU. Use the throughput
columns to compare server capacity and the p95 columns to compare request latency
under the same load.

## Reproduce the benchmark

Run `npm run bench:dashboard` for the [dashboard benchmark](../../tests/rps/dashboard.mjs).
Allow about 6½ minutes after the builds. It compares a single production
Node process running Vue and Vuetify SSR with the native dashboard binary
using `GOMAXPROCS=4`. Both render Overview (`/`), Holdings (`/holdings`),
Watchlist (`/watchlist`) and Transactions (`/transactions`) from the same
eight-position portfolio. Only Overview includes the six-month chart.
Each request includes fresh SSR, serialization of the
hydration payload, page assembly and HTTP transfer. Fixture data and chart
coordinates are already in memory. A [benchmark-only loader](../../samples/dashboard/platform/benchmark.go)
keeps the separate service out of both timing windows. HTML is never cached.

The [shared runner](../../tests/rps/http.mjs) verifies identical full response
bodies before timing. The dashboard uses 1, 4, 16 and 64 connections and
the same loopback client as the [playground benchmark](benchmarks.md#http-requests-per-second).
The servers alternate order over three rounds. Each round includes one second
of warmup and three seconds of measurement. The test excludes browser assets,
TLS, compression, external data access and browser hydration.
