//go:build dashboard

package main

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// Use the real handler, generated loader and HTTP client. Simulated time
// makes the order and deadline checks independent of machine load.
func TestOverviewLoaders(t *testing.T) {
	const summary = `{"page":"Overview","positions":[{}],"assets":[{}],"balance":"$10","ranges":["1M"]}`
	const trend = `{"range":"1M","samples":[10],"path":"M0 0","period":"past month"}`

	for _, tc := range []struct {
		name              string
		status, elapsedMS int
		chartStop         error
	}{
		{"sequential baseline", 200, 70, nil},
		{"sequential page deadline", 504, 2000, context.DeadlineExceeded},
		{"chart first", 200, 50, nil},
		{"chart failure", 200, 50, nil},
		{"wrong chart", 200, 50, nil},
		{"chart deadline", 200, 500, context.DeadlineExceeded},
		{"summary failure", 502, 50, context.Canceled},
		{"summary deadline", 504, 2000, nil},
		{"parent cancellation", 0, 5, context.Canceled},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var summaries, charts atomic.Int32
				old := http.DefaultTransport
				defer func() { http.DefaultTransport = old }()

				http.DefaultTransport = transport(func(r *http.Request) (*http.Response, error) {
					var body string
					switch r.URL.RequestURI() {
					case "/api/portfolio/summary?page=Overview":
						summaries.Add(1)
						if tc.name == "summary deadline" || tc.name == "parent cancellation" {
							<-r.Context().Done()
							return nil, r.Context().Err()
						}
						if tc.name == "sequential page deadline" {
							// Only 200 ms of the page budget remain for the 500 ms chart.
							time.Sleep(1800 * time.Millisecond)
						} else {
							time.Sleep(50 * time.Millisecond)
						}
						if tc.name == "summary failure" {
							return nil, errors.New("private upstream error")
						}
						body = summary
					case "/api/portfolio/trend?range=1M":
						charts.Add(1)
						if tc.chartStop != nil {
							<-r.Context().Done()
							if r.Context().Err() != tc.chartStop {
								t.Errorf("chart stopped with %v", r.Context().Err())
							}
							return nil, r.Context().Err()
						}
						time.Sleep(20 * time.Millisecond)
						body = trend
						if tc.name == "chart failure" {
							return nil, errors.New("private upstream error")
						}
						if tc.name == "wrong chart" {
							body = strings.Replace(trend, "1M", "6M", 1)
						}
					default:
						t.Error("unexpected request", r.URL)
						return nil, errors.New("unexpected request")
					}

					return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/json"}},
						Body: io.NopCloser(strings.NewReader(body))}, nil
				})

				client, err := data.NewClient("https://example.test", 3*time.Second)
				if err != nil {
					t.Fatal(err)
				}

				var handler http.Handler
				if tc.name == "sequential baseline" || tc.name == "sequential page deadline" {
					handler, err = dashboard(func(ctx context.Context, q core.PortfolioQuery) (*core.PortfolioSnapshot, error) {
						return core.LoadDashboardSequential(ctx, client, &q)
					})
				} else {
					handler, err = liveDashboard(client)
				}

				if err != nil {
					t.Fatal(err)
				}

				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				if tc.name == "parent cancellation" {
					time.AfterFunc(5*time.Millisecond, cancel)
				}

				w := httptest.NewRecorder()
				start := time.Now()
				handler.ServeHTTP(w, httptest.NewRequestWithContext(ctx, "GET", "/?range=1M", nil))
				if time.Since(start) != time.Duration(tc.elapsedMS)*time.Millisecond || summaries.Load() != 1 || charts.Load() != 1 {
					t.Fatalf("elapsed %v, summaries %d, charts %d", time.Since(start), summaries.Load(), charts.Load())
				}

				body := w.Body.String()
				if tc.status == 0 {
					if body != "" {
						t.Fatal("published data after cancellation")
					}
					return
				}
				if w.Code != tc.status || strings.Contains(body, "private upstream error") {
					t.Fatal("unexpected response", w.Code)
				}

				if tc.status != 200 {
					if strings.Contains(body, "colada-state") || !strings.Contains(body, "app-error") {
						t.Fatal("published a failed snapshot")
					}
					return
				}

				partial := tc.name != "chart first" && tc.name != "sequential baseline"
				if !strings.Contains(body, "$10") || !strings.Contains(body, `"selectedRange":"1M"`) ||
					strings.Contains(body, `"trend":null`) != partial || strings.Contains(body, "Retry chart") != partial ||
					strings.Contains(body, "past month") == partial {
					t.Fatal("unexpected rendered chart or hydration state")
				}
			})
		})
	}
}
