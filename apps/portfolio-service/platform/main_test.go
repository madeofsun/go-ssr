//go:build portfolio

package main

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	renderer "vue-go-ssr/apps/dashboard/dist-go"
)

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
