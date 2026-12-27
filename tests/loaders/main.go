//go:build portfolio

// Command loaders compares generated dashboard loaders with a shared CPU
// budget for the calling workers, HTTP client and sample portfolio service.
package main

import (
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"runtime"
	"slices"
	"text/tabwriter"
	"time"

	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	"github.com/madeofsun/go-ssr/samples/portfolio-service/platform/api"
)

func median[T ~int64 | ~float64](runs []result, field func(result) T) T {
	values := make([]T, len(runs))
	for i, r := range runs {
		values[i] = field(r)
	}
	slices.Sort(values)
	return values[len(values)/2]
}

func summarize(runs []result) result {
	var total int
	for _, r := range runs {
		total += r.count
	}
	return result{
		count: total,
		rps:   median(runs, func(r result) float64 { return r.rps }),
		p50:   median(runs, func(r result) time.Duration { return r.p50 }),
		p95:   median(runs, func(r result) time.Duration { return r.p95 }),
		p99:   median(runs, func(r result) time.Duration { return r.p99 }),
		peak:  median(runs, func(r result) int64 { return r.peak }),
	}
}

func main() {
	rounds := flag.Int("rounds", 3, "positive odd number of paired rounds")
	warmup := flag.Duration("warmup", 500*time.Millisecond, "warmup per loader per round")
	duration := flag.Duration("duration", 3*time.Second, "measurement window per loader per round")
	flag.Parse()
	if *rounds < 1 || *rounds%2 == 0 || *warmup < 0 || *duration <= 0 {
		log.Fatal("expected positive odd rounds, nonnegative warmup and positive duration")
	}
	if runtime.GOMAXPROCS(0) > 4 {
		runtime.GOMAXPROCS(4)
	}

	workers := []int{1, 4, 16, 64}
	// Retain the full working set of keep-alive connections in both cases.
	// Otherwise the default two idle slots cause dial churn in the delayed runs.
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.MaxIdleConnsPerHost = 2 * slices.Max(workers)
	tr.MaxIdleConns = tr.MaxIdleConnsPerHost
	http.DefaultTransport = tr
	handler, err := api.Handler()
	if err != nil {
		log.Fatal(err)
	}
	if err := verify(handler); err != nil {
		log.Fatal(err)
	}

	fmt.Printf("%s %s/%s GOMAXPROCS=%d, identical Overview state and HTML\n",
		runtime.Version(), runtime.GOOS, runtime.GOARCH, runtime.GOMAXPROCS(0))
	fmt.Printf("Paired rounds: %d, %s warmup + %s measured per loader\n", *rounds, *warmup, *duration)
	out := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(out, "Summary+chart\tWorkers\tLoader\tLoads total\tLoads/s\tp50 ms\tp95 ms\tp99 ms\tPeak HTTP\tSpeedup")
	loaders := []loader{core.LoadDashboardSequential, core.LoadDashboard}
	names := []string{"sequential", "parallel"}

	for _, wait := range []delays{{}, {20 * time.Millisecond, 10 * time.Millisecond}} {
		for _, n := range workers {
			var runs [2][]result
			for round := range *rounds {
				for i := range loaders {
					idx := (round + i) % 2 // alternate which loader runs first
					r, err := measure(handler, wait, loaders[idx], n, *warmup, *duration)
					if err != nil {
						log.Fatalf("%s, %d workers, round %d: %v", names[idx], n, round+1, err)
					}
					runs[idx] = append(runs[idx], r)
				}

				fmt.Printf("%s+%s workers=%d round=%d sequential=%.1f parallel=%.1f loads/s\n",
					wait.summary, wait.chart, n, round+1, runs[0][round].rps, runs[1][round].rps)
			}

			baseline := summarize(runs[0])
			for i, r := range []result{baseline, summarize(runs[1])} {
				fmt.Fprintf(out, "%s+%s\t%d\t%s\t%d\t%.1f\t%.3f\t%.3f\t%.3f\t%d\t%.2fx\n",
					wait.summary, wait.chart, n, names[i], r.count, r.rps, r.p50.Seconds()*1e3,
					r.p95.Seconds()*1e3, r.p99.Seconds()*1e3, r.peak, r.rps/baseline.rps)
			}
		}
	}

	out.Flush()
}
