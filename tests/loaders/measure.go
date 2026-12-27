//go:build portfolio

package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"sync/atomic"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	"github.com/madeofsun/go-ssr/samples/dashboard/platform/render"
)

type loader func(context.Context, *data.Client, *core.PortfolioQuery) (*core.PortfolioSnapshot, error)

type delays struct{ summary, chart time.Duration }

// Instrument the real sample API, including its response encoding. Artificial
// waits live here so the generated clients still cross a real HTTP connection.
type probe struct {
	api               http.Handler
	wait              delays
	summaries, charts atomic.Int64
	active, peak      atomic.Int64
}

func (p *probe) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var delay time.Duration
	switch r.URL.RequestURI() {
	case "/api/portfolio/summary?page=Overview":
		p.summaries.Add(1)
		delay = p.wait.summary
	case "/api/portfolio/trend?range=6M":
		p.charts.Add(1)
		delay = p.wait.chart
	default:
		http.Error(w, "unexpected benchmark query", http.StatusBadRequest)
		return
	}

	active := p.active.Add(1)
	defer p.active.Add(-1)
	for old := p.peak.Load(); active > old; old = p.peak.Load() {
		if p.peak.CompareAndSwap(old, active) {
			break
		}
	}

	if delay > 0 {
		select {
		case <-time.After(delay):
		case <-r.Context().Done():
			return
		}
	}

	p.api.ServeHTTP(w, r)
}

func overview(ctx context.Context, client *data.Client, load loader) (*core.PortfolioSnapshot, error) {
	q := core.PortfolioQuery{Page: "Overview", Range: "6M"}
	state, err := load(ctx, client, &q)
	if err != nil {
		return nil, err
	}
	if state == nil || state.Page != q.Page || state.SelectedRange != q.Range ||
		state.Trend == nil || state.Trend.Range != q.Range {
		return nil, errors.New("incomplete or incorrect overview")
	}
	return state, nil
}

// Compare the entire result and its SSR fragment before timing loaders alone.
func verify(api http.Handler) error {
	server := httptest.NewServer(api)
	defer server.Close()

	client, err := data.NewClient(server.URL, 3*time.Second)
	if err != nil {
		return err
	}

	sequential, err := overview(context.Background(), client, core.LoadDashboardSequential)
	if err != nil {
		return err
	}

	parallel, err := overview(context.Background(), client, core.LoadDashboard)
	if err != nil {
		return err
	}
	if !reflect.DeepEqual(sequential, parallel) || render.HTML(render.Model(sequential)) != render.HTML(render.Model(parallel)) {
		return errors.New("sequential and parallel dashboard results differ")
	}
	return nil
}

type result struct {
	count         int
	rps           float64
	p50, p95, p99 time.Duration
	peak          int64
}

// Each worker has one outstanding load. Stop starting loads at the deadline
// and include the drain time in throughput so every counted load finishes.
func window(client *data.Client, load loader, workers int, duration time.Duration) (result, error) {
	group, ctx := errgroup.WithContext(context.Background())
	samples := make([][]time.Duration, workers)
	start := time.Now()
	end := start.Add(duration)

	for i := range workers {
		group.Go(func() error {
			// Give each concurrent loader its own cancellation tree. Sharing
			// one parent across workers would contend on its child registry.
			root, cancel := context.WithCancel(ctx)
			defer cancel()

			var local []time.Duration
			for {
				sent := time.Now()
				if !sent.Before(end) {
					break
				}
				if _, err := overview(root, client, load); err != nil {
					return err
				}
				local = append(local, time.Since(sent))
			}

			samples[i] = local
			return nil
		})
	}

	if err := group.Wait(); err != nil {
		return result{}, err
	}

	elapsed := time.Since(start)
	times := slices.Concat(samples...)
	if len(times) == 0 {
		return result{}, errors.New("measurement window too short")
	}

	slices.Sort(times)
	percentile := func(p int) time.Duration { return times[(len(times)*p-1)/100] }
	return result{
		count: len(times),
		rps:   float64(len(times)) / elapsed.Seconds(),
		p50:   percentile(50),
		p95:   percentile(95),
		p99:   percentile(99),
	}, nil
}

func measure(api http.Handler, wait delays, load loader, workers int, warmup, duration time.Duration) (result, error) {
	p := &probe{api: api, wait: wait}
	server := httptest.NewServer(p)
	defer server.Close()

	client, err := data.NewClient(server.URL, 3*time.Second)
	if err != nil {
		return result{}, err
	}

	if warmup > 0 {
		if _, err := window(client, load, workers, warmup); err != nil {
			return result{}, err
		}
		p.summaries.Store(0)
		p.charts.Store(0)
		p.peak.Store(0)
	}

	r, err := window(client, load, workers, duration)
	if err != nil {
		return result{}, err
	}
	if p.summaries.Load() != int64(r.count) || p.charts.Load() != int64(r.count) {
		return result{}, fmt.Errorf("got %d summaries and %d charts for %d loads", p.summaries.Load(), p.charts.Load(), r.count)
	}

	r.peak = p.peak.Load()
	return r, nil
}
