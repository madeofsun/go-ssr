//go:build portfolio

package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	renderer "vue-go-ssr/apps/dashboard/dist-go"
)

func TestIndependentQueries(t *testing.T) {
	h, err := service()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		method, path string
		status       int
	}{
		{"GET", renderer.LoadSummaryPath + "?page=Holdings", 200},
		{"GET", renderer.LoadTrendPath + "?range=1Y", 200},
		{"GET", renderer.LoadSummaryPath + "?page=Unknown", 400},
		{"GET", renderer.LoadTrendPath + "?range=Unknown", 400},
		{"POST", renderer.LoadSummaryPath, 405},
		{"POST", renderer.LoadTrendPath, 405},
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
		if req.URL.Path == renderer.LoadSummaryPath {
			if string(fields["page"]) != `"Holdings"` || fields["positions"] == nil || fields["trend"] != nil {
				t.Fatal("expected a summary without chart data")
			}
		} else if string(fields["range"]) != `"1Y"` || fields["samples"] == nil || fields["positions"] != nil {
			t.Fatal("expected chart data without the summary")
		}
	}
}

func TestService(t *testing.T) {
	h, err := service()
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
		req := httptest.NewRequest(tc.method, renderer.LoadPortfolioPath+tc.path, nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != tc.code {
			t.Fatalf("%s: status %d", tc.path, w.Code)
		}
		if tc.code != 200 {
			continue
		}
		var p renderer.Portfolio
		if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
			t.Fatal(err)
		}
		if p.Page != req.URL.Query().Get("page") || p.Trend.Range != req.URL.Query().Get("range") || len(p.Positions) != 9 {
			t.Errorf("%s: wrong service snapshot", tc.path)
		}
	}
}
