//go:build dashboard

package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIsolatedDashboardRequests(t *testing.T) {
	handler, err := dashboard()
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
			for _, part := range []string{"<h1>" + test.page + "</h1>", `"range":"` + test.period + `"`, `"filter":"` + test.filter + `"`} {
				if !strings.Contains(body, part) {
					t.Errorf("missing %s on %s", part, test.path)
				}
			}
		})
	}
}
