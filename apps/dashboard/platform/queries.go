//go:build dashboard

package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"

	"vue-go-ssr/apps/dashboard/dist-go"
	"vue-go-ssr/go/data"
)

var pages = map[string]string{"/": "Overview", "/holdings": "Holdings", "/watchlist": "Watchlist", "/transactions": "Transactions"}

func liveDashboard(client *data.Client) (http.Handler, error) {
	mux, err := dashboardWithClient(func(ctx context.Context, q vueApp.PortfolioQuery) (*vueApp.Portfolio, error) {
		return vueApp.LoadDashboard(ctx, client, &q)
	}, client)
	if err != nil {
		return nil, err
	}
	// The browser already runs the shared loader. Each endpoint forwards only
	// its own typed query, never a second invocation of the whole loader.
	api := queryAPI(client)
	mux.HandleFunc(vueApp.LoadSummaryPath, api)
	mux.HandleFunc(vueApp.LoadTrendPath, api)
	mux.HandleFunc(vueApp.LoadPortfolioPath, api)
	return mux, nil
}

func validPage(page string) bool {
	for _, name := range pages {
		if name == page {
			return true
		}
	}
	return false
}

func validRange(period string) bool {
	return slices.Contains([]string{"1W", "1M", "3M", "6M", "1Y", "ALL"}, period)
}

func viewOptions(query url.Values) (period, filter string, ok bool) {
	period, filter = query.Get("range"), query.Get("filter")
	if period == "" {
		period = "6M"
	}
	if filter == "" {
		filter = "All"
	}
	return period, filter, validRange(period) && slices.Contains([]string{"Stocks", "Crypto", "ETFs", "All"}, filter)
}

func unavailable(w http.ResponseWriter, err error) {
	if errors.Is(err, context.DeadlineExceeded) {
		http.Error(w, "portfolio service timed out", http.StatusGatewayTimeout)
		return
	}
	http.Error(w, "portfolio service unavailable", http.StatusBadGateway)
}

func queryAPI(client *data.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		ctx := r.Context()
		q := r.URL.Query()
		page := q.Get("page")
		if r.URL.Path != vueApp.LoadTrendPath && !validPage(page) {
			http.Error(w, "unknown page", http.StatusBadRequest)
			return
		}
		var payload []byte
		var err error
		switch r.URL.Path {
		case vueApp.LoadSummaryPath:
			var summary *vueApp.PortfolioSummary
			summary, err = vueApp.LoadSummary(ctx, client, vueApp.SummaryQuery{Page: page})
			if err == nil && summary.Page == page && len(summary.Positions) > 0 && len(summary.Assets) == len(summary.Positions) {
				payload, err = json.Marshal(summary)
			}
		case vueApp.LoadTrendPath:
			period := q.Get("range")
			if !validRange(period) {
				http.Error(w, "unknown chart range", http.StatusBadRequest)
				return
			}
			var trend *vueApp.Trend
			trend, err = vueApp.LoadTrend(ctx, client, vueApp.TrendQuery{Range: period})
			if err == nil && trend.Range == period && len(trend.Samples) > 0 {
				payload, err = json.Marshal(trend)
			}
		case vueApp.LoadPortfolioPath:
			// Keep the full snapshot API for callers outside the dashboard.
			period, filter, ok := viewOptions(q)
			if !ok {
				http.Error(w, "unknown chart range or filter", http.StatusBadRequest)
				return
			}
			var state *vueApp.Portfolio
			state, err = vueApp.LoadPortfolio(ctx, client, vueApp.PortfolioQuery{Page: page, Range: period})
			if err == nil && state.Page == page && state.Trend != nil && state.Trend.Range == period &&
				len(state.Positions) > 0 && len(state.Assets) == len(state.Positions) && len(state.Trend.Samples) > 0 {
				state.Filter = filter
				state.Hidden = q.Get("hidden") == "1"
				payload, err = json.Marshal(state)
			}
		}
		if ctx.Err() != nil {
			return
		}
		if err != nil || payload == nil {
			unavailable(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(payload)
	}
}
