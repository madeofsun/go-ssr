# Dashboard data loading

Run `npm run bench:loaders` from the repository root. Allow about three minutes
on an idle machine. No preview servers are needed. For a quick functional check
use `npm run bench:loaders -- -rounds=1 -warmup=100ms -duration=250ms`.

## Results

Measured on an Apple M1 Pro, macOS arm64, Go 1.27.5, `GOMAXPROCS=4`,
at commit `cf5a172`, when the 2 s deadline covered only the summary.
The historical tables below predate the change to a full Overview deadline.
The two loaders completed 685,118 measured loads across
the three rounds and eight cases.

**Keep the parallel loader for independent queries that spend time waiting.**
With added service delays, it delivered 52–58% more complete loads per second
and reduced median latency by 34–37%. At 64 workers the tradeoff was a peak
of 128 simultaneous upstream requests, double the sequential peak. Check the
upstream connection budget before increasing concurrency.

With no added wait, results depended on concurrency. At 16 workers parallel
throughput fell in all three rounds and p95 latency rose 41%. At 64 workers
the two throughput medians were within 1% of each other and the winner
varied by round. These numbers describe this host and workload. They do
not establish a general threshold for switching schedules.

### No added delay

| Workers | Schedule | Total loads | Loads/s | p50 ms | p95 ms | p99 ms | Peak HTTP | Speedup |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Sequential | 29349 | 3263.2 | 0.291 | 0.411 | 0.602 | 1 | 1.00x |
| 1 | Parallel | 39963 | 4460.5 | 0.207 | 0.345 | 0.533 | 2 | 1.37x |
| 4 | Sequential | 89103 | 9921.4 | 0.346 | 0.764 | 0.886 | 4 | 1.00x |
| 4 | Parallel | 96269 | 10911.1 | 0.300 | 0.790 | 0.933 | 5 | 1.10x |
| 16 | Sequential | 93590 | 10493.9 | 1.485 | 2.651 | 3.290 | 6 | 1.00x |
| 16 | Parallel | 77796 | 8740.2 | 1.651 | 3.738 | 4.827 | 7 | 0.83x |
| 64 | Sequential | 99887 | 11060.6 | 5.381 | 11.103 | 14.235 | 8 | 1.00x |
| 64 | Parallel | 99961 | 11133.5 | 5.269 | 10.836 | 14.090 | 9 | 1.01x |

### 20 ms summary and 10 ms chart

| Workers | Schedule | Total loads | Loads/s | p50 ms | p95 ms | p99 ms | Peak HTTP | Speedup |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Sequential | 259 | 28.5 | 33.809 | 38.364 | 44.933 | 1 | 1.00x |
| 1 | Parallel | 399 | 44.4 | 22.111 | 25.566 | 29.874 | 2 | 1.56x |
| 4 | Sequential | 1032 | 113.0 | 34.169 | 40.095 | 47.142 | 4 | 1.00x |
| 4 | Parallel | 1569 | 172.3 | 22.450 | 27.532 | 33.948 | 8 | 1.53x |
| 16 | Sequential | 4152 | 457.4 | 34.305 | 40.109 | 49.424 | 16 | 1.00x |
| 16 | Parallel | 6576 | 723.3 | 21.765 | 24.812 | 26.228 | 32 | 1.58x |
| 64 | Sequential | 17664 | 1954.9 | 32.492 | 35.670 | 37.139 | 64 | 1.00x |
| 64 | Parallel | 27549 | 3038.5 | 20.729 | 22.663 | 23.954 | 128 | 1.55x |

The one-worker sequential case with delays completed about 86 loads per
round. Its p99 is close to the slowest load in each round. Use a longer
`-duration` for more precise tail measurements.

## What is timed

One load returns a complete Overview snapshot for the six-month range. The
[sequential baseline](../../samples/dashboard/src/core/portfolio.go.ts) awaits the
summary and then the chart. The live loader starts both with `Routine.parallel`.
Both [generated Go functions](../../samples/dashboard/.go-ssr/go/core/portfolio.ts.go)
allow 2 s for the entire Overview load, including the snapshot. The chart
gets up to 500 ms from its start, bounded by the remaining page budget.
Both use the same queries, validation, optional chart recovery and snapshot construction.

The [runner](main.go) starts the [sample API](../../samples/portfolio-service/platform/api/http.go)
on a loopback port. Workers, client and service share **one Go process with
`GOMAXPROCS=4`**. Go can use additional OS threads for blocking I/O.
The benchmark transport retains up to 128 idle connections so that either
schedule can reuse connections at 64 workers. This setting is local to the
benchmark. The production client keeps its usual pool settings.

- The [measurement code](measure.go) checks the two states and rendered HTML
  for equality before timing. Timed loads include HTTP, service work, JSON
  encoding and decoding, and assembling the snapshot. Rendering and the
  browser are outside the timed interval. See the [rendering benchmark](../rps/dashboard.mjs)
  for page throughput.
- Each worker immediately starts another load when the previous one finishes.
  Throughput counts successful loads divided by elapsed time, including the
  time for the last outstanding loads to finish. Each load makes two HTTP
  requests. The run fails on errors, partial snapshots or query count mismatches.
- Every case has three paired rounds. The starting order alternates.
  Each loader gets 500 ms to warm up, then a 3 s window to start loads.
  The table reports independent medians of the three throughput, latency
  percentile and peak concurrency measurements. Speedup divides parallel
  throughput by sequential throughput.
- Peak HTTP counts simultaneous service handlers. The delayed case adds
  waits of 20 ms for the summary and 10 ms for the chart inside the handlers.
  The operating system can wake timers later than requested. The case with
  zero added delay still uses real HTTP.

## Scheduling overhead

The [runtime benchmark](../../packages/runtime/go/routine/parallel_test.go) replaces each HTTP
operation with an immediate context check, retaining both deadline scopes.
The difference estimates the added cost of creating a child group, launching
two goroutines, joining them and releasing the group. These are elapsed times
per pair of tasks. They do not measure CPU time or total allocations for a
dashboard request. Values below are medians of three runs.

| Schedule | Time per pair | Bytes per pair | Allocations per pair |
| --- | ---: | ---: | ---: |
| Sequential | 681 ns | 544 | 8 |
| Parallel | 5,772 ns | 1,184 | 18 |
| Added cost | 5,091 ns | 640 | 10 |
