//go:build portfolio

package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
)

func TestIndependentQueries(t *testing.T) {
	h, err := Handler()
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		method, path string
		status       int
	}{
		{"GET", core.LoadSummaryPath + "?page=Holdings", 200},
		{"GET", core.LoadTrendPath + "?range=1Y", 200},
		{"GET", core.LoadSummaryPath + "?page=Unknown", 400},
		{"GET", core.LoadTrendPath + "?range=Unknown", 400},
		{"POST", core.LoadSummaryPath, 405},
		{"POST", core.LoadTrendPath, 405},
	} {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != tc.status {
			t.Fatalf("%s: status %d", tc.path, w.Code)
		}
		if w.Code != http.StatusOK {
			continue
		}
		if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Content-Type") != "application/json" {
			t.Fatal(w.Header())
		}

		var fields map[string]json.RawMessage
		if err := json.Unmarshal(w.Body.Bytes(), &fields); err != nil {
			t.Fatal(err)
		}

		if req.URL.Path == core.LoadSummaryPath {
			if string(fields["page"]) != `"Holdings"` || fields["positions"] == nil || fields["trend"] != nil {
				t.Fatal("expected a summary without chart data")
			}
		} else if string(fields["range"]) != `"1Y"` || fields["samples"] == nil || fields["positions"] != nil {
			t.Fatal("expected chart data without the summary")
		}
	}
}

func TestService(t *testing.T) {
	h, err := Handler()
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		method, path string
		code         int
	}{
		{"GET", "?range=1M&page=Holdings", 200},
		{"GET", "?range=6M&page=Overview", 200},
		{"GET", "?range=ALL&page=Invalid", 400},
		{"GET", "?range=unknown&page=Overview", 400},
		{"POST", "?range=1M&page=Overview", 405},
	} {
		req := httptest.NewRequest(tc.method, core.LoadPortfolioPath+tc.path, nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != tc.code {
			t.Fatalf("%s: status %d", tc.path, w.Code)
		}
		if tc.code != 200 {
			continue
		}

		var p core.Portfolio
		if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
			t.Fatal(err)
		}
		if p.Page != req.URL.Query().Get("page") || p.Trend.Range != req.URL.Query().Get("range") || len(p.Positions) != 9 {
			t.Errorf("%s: wrong service snapshot", tc.path)
		}
	}
}
