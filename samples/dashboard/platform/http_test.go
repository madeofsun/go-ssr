//go:build dashboard

package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	"github.com/madeofsun/go-ssr/samples/dashboard/src/plugins"
)

func TestIsolatedDashboardRequests(t *testing.T) {
	raw, err := os.ReadFile("../../portfolio-service/dist/data.json")
	if err != nil {
		t.Fatal(err)
	}

	var demo struct {
		State  core.PortfolioSnapshot
		Trends map[string]*core.Trend
	}
	if err := json.Unmarshal(raw, &demo); err != nil {
		t.Fatal(err)
	}

	handler, err := dashboard(func(ctx context.Context, q core.PortfolioQuery) (*core.PortfolioSnapshot, error) {
		state := demo.State
		state.Trend = demo.Trends[q.Range]
		state.SelectedRange = q.Range
		state.Page = q.Page
		return &state, nil
	})
	if err != nil {
		t.Fatal(err)
	}

	for _, test := range []struct{ path, page, period, filter string }{
		{"/", "Overview", "6M", "All"},
		{"/holdings?range=1M&filter=ETFs", "Holdings", "1M", "ETFs"},
		{"/watchlist?range=1W&filter=Stocks", "Watchlist", "1W", "Stocks"},
		{"/transactions", "Transactions", "6M", "All"},
	} {
		test := test
		t.Run(test.page, func(t *testing.T) {
			t.Parallel()
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, httptest.NewRequest("GET", test.path, nil))
			body := response.Body.String()
			for _, part := range []string{"<h1>" + test.page + "</h1>", `"selectedRange":"` + test.period + `"`, `"filter":"` + test.filter + `"`} {
				if !strings.Contains(body, part) {
					t.Errorf("missing %s on %s", part, test.path)
				}
			}
		})
	}
}

func TestSummaryOnlyAndLegacySnapshot(t *testing.T) {
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if (r.URL.RequestURI() != "/api/portfolio/summary?page=Holdings" && r.URL.RequestURI() != "/api/portfolio?page=Holdings&range=1M") ||
			r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Errorf("unexpected forwarded request %v", r)
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"page":"Holdings","positions":[{"symbol":"A"}],"assets":[{"symbol":"A","name":"</script><script>oops()"}],"trend":{"range":"1M","samples":[1]},"internalSecret":"private-only"}`))
	}))
	defer upstream.Close()

	client, err := data.NewClient(upstream.URL, time.Second)
	if err != nil {
		t.Fatal(err)
	}

	h, err := liveDashboard(client)
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		path   string
		status int
		calls  int32
	}{
		{"/client", 200, 0},
		{"/api/portfolio?page=Unknown", 400, 0},
		{"/holdings?range=nope", 400, 0},
		{"/holdings?range=1M&filter=Stocks&token=secret", 200, 1},
		{"/api/portfolio?range=1M&page=Holdings", 200, 2},
	} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest("GET", tc.path, nil)
		req.Header.Set("Authorization", "Bearer private")
		req.Header.Set("Cookie", "private")
		h.ServeHTTP(w, req)
		if w.Code != tc.status || calls.Load() != tc.calls || strings.Contains(w.Body.String(), "private-only") ||
			strings.Contains(w.Body.String(), "</script><script>oops") {
			t.Errorf("%s status %d, calls %d, body %s", tc.path, w.Code, calls.Load(), w.Body.String())
		}
	}
}

func TestBrowserQueryIsolation(t *testing.T) {
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Error("forwarded browser credentials")
		}
		w.Header().Set("Content-Type", "application/json")

		switch r.URL.RequestURI() {
		case "/api/portfolio/summary?page=Holdings":
			w.Write([]byte(`{"page":"Holdings","positions":[{}],"assets":[{}],"private":1}`))
		case "/api/portfolio/trend?range=1M":
			w.Write([]byte(`{"range":"1M","samples":[1],"private":1}`))
		case "/api/portfolio/trend?range=1W":
			w.Write([]byte(`{"range":"6M","samples":[1]}`))
		default:
			t.Error("unexpected upstream query", r.URL)
			w.WriteHeader(500)
		}
	}))
	defer upstream.Close()

	client, err := data.NewClient(upstream.URL, time.Second)
	if err != nil {
		t.Fatal(err)
	}

	h, err := liveDashboard(client)
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		path          string
		status, calls int
	}{
		{"summary?page=Unknown", 400, 0},
		{"trend?range=bad", 400, 0},
		{"summary?page=Holdings&range=1M&token=secret", 200, 1},
		{"trend?range=1M&page=Holdings&token=secret", 200, 2},
		{"trend?range=1W", 502, 3},
	} {
		req := httptest.NewRequest("GET", "/api/portfolio/"+tc.path, nil)
		req.Header.Set("Authorization", "Bearer private")
		req.Header.Set("Cookie", "private")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != tc.status || int(calls.Load()) != tc.calls || strings.Contains(w.Body.String(), "private") ||
			w.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s status %d, calls %d, body %s", tc.path, w.Code, calls.Load(), w.Body.String())
		}
	}
}

func TestServiceErrors(t *testing.T) {
	for _, tc := range []struct {
		err  error
		code int
	}{
		{errors.New("private upstream error"), 502},
		{context.DeadlineExceeded, 504},
		{nil, 502},
	} {
		ctx, cancel := context.WithCancel(context.Background())
		req := httptest.NewRequest("GET", "/", nil).WithContext(ctx)
		h, err := dashboard(func(ctx context.Context, q core.PortfolioQuery) (*core.PortfolioSnapshot, error) {
			if ctx != req.Context() {
				t.Fatal("lost request context")
			}
			return &core.PortfolioSnapshot{}, tc.err
		})
		if err != nil {
			t.Fatal(err)
		}

		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		cancel()
		if w.Code != tc.code || strings.Contains(w.Body.String(), "private") || !strings.Contains(w.Body.String(), `id="pinia-state">{}</script>`) || !strings.Contains(w.Body.String(), "app-error") {
			t.Errorf("unsafe failure response %d: %s", w.Code, w.Body.String())
		}
	}
}

func TestPortfolioAccountIsRequestScoped(t *testing.T) {
	raw, err := os.ReadFile("../../portfolio-service/dist/data.json")
	if err != nil {
		t.Fatal(err)
	}
	var demo struct{ State core.PortfolioSnapshot }
	if err := json.Unmarshal(raw, &demo); err != nil {
		t.Fatal(err)
	}
	handler, err := dashboard(func(_ context.Context, q core.PortfolioQuery) (*core.PortfolioSnapshot, error) {
		state := demo.State
		state.Page = q.Page
		return &state, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, owner := range []string{"alice", "bob", ""} {
		t.Run("owner="+owner, func(t *testing.T) {
			t.Parallel()
			req := httptest.NewRequestWithContext(plugins.WithOwner(t.Context(), owner), "GET", "/", nil)
			req.Header.Set("Authorization", "private-credential")
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, req)
			name := owner
			if name == "" {
				name = "Jamie Davis"
			}
			body := response.Body.String()
			if response.Code != http.StatusOK || !strings.Contains(body, "<b>"+name+"</b>") || !strings.Contains(body, `"accountName":"`+name+`"`) || strings.Contains(body, "private-credential") {
				t.Fatalf("incorrect account or hydration data for %q, HTTP %d", name, response.Code)
			}
		})
	}
}
