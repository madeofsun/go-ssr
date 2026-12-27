//go:build portfolio

package main

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	"github.com/madeofsun/go-ssr/samples/portfolio-service/platform/api"
)

func TestMeasurementWindow(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		// Four loads start before the cutoff. The last finishes at 100 ms.
		latencies := []time.Duration{10, 20, 30, 40}
		load := func(_ context.Context, _ *data.Client, q *core.PortfolioQuery) (*core.PortfolioSnapshot, error) {
			time.Sleep(latencies[0] * time.Millisecond)
			latencies = latencies[1:]
			return &core.PortfolioSnapshot{Page: q.Page, SelectedRange: q.Range, Trend: &core.Trend{Range: q.Range}}, nil
		}

		r, err := window(nil, load, 1, 80*time.Millisecond)
		if err != nil || r.count != 4 || r.rps != 40 || r.p50 != 20*time.Millisecond ||
			r.p95 != 40*time.Millisecond || r.p99 != 40*time.Millisecond {
			t.Fatalf("unexpected measurements %+v, %v", r, err)
		}
	})
}

func TestSummaryUsesIndependentMedians(t *testing.T) {
	r := summarize([]result{
		{count: 10, rps: 20, p50: 7, p95: 25, p99: 40, peak: 2},
		{count: 12, rps: 31, p50: 4, p95: 16, p99: 90, peak: 3},
		{count: 11, rps: 30, p50: 5, p95: 20, p99: 25, peak: 3},
	})
	if r != (result{count: 33, rps: 30, p50: 5, p95: 20, p99: 40, peak: 3}) {
		t.Fatal(r)
	}
}

func TestDashboardComparison(t *testing.T) {
	h, err := api.Handler()
	if err != nil {
		t.Fatal(err)
	}
	if err := verify(h); err != nil {
		t.Fatal(err)
	}

	for _, load := range []loader{core.LoadDashboardSequential, core.LoadDashboard} {
		if _, err := measure(h, delays{}, load, 2, 20*time.Millisecond, 50*time.Millisecond); err != nil {
			t.Fatal(err)
		}
	}
	// A recovered chart failure is valid product behavior but invalidates a
	// successful-load comparison. A cached result would skip the queries.
	failing := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == core.LoadTrendPath {
			w.WriteHeader(503)
			return
		}
		h.ServeHTTP(w, r)
	})
	if err := verify(failing); err == nil || !strings.Contains(err.Error(), "incomplete") {
		t.Fatalf("accepted partial dashboard: %v", err)
	}

	cached := func(_ context.Context, _ *data.Client, q *core.PortfolioQuery) (*core.PortfolioSnapshot, error) {
		return &core.PortfolioSnapshot{Page: q.Page, SelectedRange: q.Range, Trend: &core.Trend{Range: q.Range}}, nil
	}
	if _, err := measure(h, delays{}, cached, 1, 0, time.Millisecond); err == nil || !strings.Contains(err.Error(), "0 summaries") {
		t.Fatalf("accepted missing requests: %v", err)
	}

	failed := func(context.Context, *data.Client, *core.PortfolioQuery) (*core.PortfolioSnapshot, error) {
		return nil, context.DeadlineExceeded
	}
	if _, err := window(nil, failed, 2, time.Second); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("ignored deadline: %v", err)
	}
}
