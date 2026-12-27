# Benchmarks

[go-ssr](../../README.md) / [Documentation](../README.md) / [Performance](../README.md#performance)

Compare [Go and Node on the dashboard](dashboard.md#dashboard-results) or run the smaller benchmarks below.
The [route delivery benchmark](route-assets.md) measures initial transfer and hydration in Chromium.
The [playground HTTP benchmark](#http-requests-per-second)
measures a complete page response with in-memory data. The [loader benchmark](#sequential-and-parallel-data-loading)
includes calls to the sample service. The [render benchmark](#rendering-only)
isolates the work of producing HTML.

## HTTP requests per second

Run `npm run bench:playground:rps` from the workspace root. Allow about 2½ minutes after
the builds. The [runner](../../tests/rps/bench.mjs) compares one production Node process
with one generated Go server using `GOMAXPROCS=4`. That limits simultaneous Go
execution. The runtime can use additional OS threads for I/O. A separate
[load generator](../../tests/rps/main.go) on the same machine also uses at most four
Go execution slots.

- Both benchmark handlers call the playground renderers on every request.
  Decoded data and the serialized hydration state are prepared once for both.
  Timing includes SSR, page assembly and HTTP response transfer. It excludes
  disk reads, JSON serialization, TLS, compression and browser assets.
- The runner compares the full page bodies byte for byte before loading each
  size (3 and 1,000 books). HTTP errors, mismatched lengths and timeouts fail the run.
- Each client keeps one request in flight per HTTP/1.1 keep-alive connection on
  loopback. The runner tests 1, 16 and 64 connections, alternating server order.
  Each round has a one-second warmup and a three-second measurement window.
- The table shows medians across three rounds for RPS and each latency percentile
  in milliseconds. Latency ends when the client has read the complete response.
  Both the client and server consume local CPU, so these results depend on the host.

## Sequential and parallel data loading

Run `npm run bench:loaders` from the repository root. Allow about three minutes.
The [loader benchmark](../../tests/loaders/README.md) measures the generated Go
loaders for Overview. Both allow 2 s for the full load including snapshot
construction. The optional chart has a nested 500 ms deadline that starts
when its query begins. Both use the same queries and chart recovery. The comparison covers two cases on the sample service,
one with no added latency and one with waits of 20 ms for the summary and
10 ms for the chart.

- Each load includes both upstream calls and JSON processing. The runner
  compares the state and rendered HTML before timing. A timeout, partial
  snapshot or unexpected query count fails the run.
- Compare complete loads per second, p50, p95 and p99 latency and peak
  concurrent service requests at 1, 4, 16 and 64 workers. The service and
  workers share one Go process with `GOMAXPROCS=4`.
- A separate [Go benchmark](../../packages/runtime/go/routine/parallel_test.go) runs the same two
  deadline scopes with immediate tasks. It reports elapsed time, allocated
  bytes and allocations per pair, isolating the cost of parallel execution.

## Rendering only

Run `go test -run '^$' -bench BenchmarkPublicStateJSON ./samples/playground/platform/render`
to measure decoding and encoding the three-book fixture separately from rendering.

Run `npm run bench:playground` to compare [Go](../../samples/playground/platform/render/render_test.go) and
[production Vue SSR](../../tests/bench.mjs) on 0, 3 and 1,000 books. Both start with
decoded inputs and produce the application HTML string. The 1,000-row input cycles
through the reading fixture with unique IDs. Vue creates an app per render. Go
calls a specialized function with a local buffer. Go also reports allocations.

These measurements exclude data loading, HTTP, page assembly, JSON serialization
and browser hydration. They measure the generated playground renderer. Use
repeated runs on the same machine when evaluating changes.
