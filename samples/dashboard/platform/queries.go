//go:build dashboard

package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"

	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	portfolio "github.com/madeofsun/go-ssr/samples/portfolio-service/src"
)

const portfolioAddr = "127.0.0.1:4182"

func liveDashboard(client *data.Client) (http.Handler, error) {
	return dashboardAPI(client, watchlistAPI(client))
}

func dashboardAPI(client *data.Client, watchlist http.HandlerFunc) (http.Handler, error) {
	mux, err := dashboardWithClient(nil, client)
	if err != nil {
		return nil, err
	}
	// Cache invalidation and chart-only retries still read individual queries.
	api := queryAPI(client)
	mux.HandleFunc(core.LoadSummaryPath, api)
	mux.HandleFunc(core.LoadTrendPath, api)
	mux.HandleFunc(core.LoadPortfolioPath, api)
	mux.HandleFunc(core.UpdateWatchlistPath, watchlist)
	return mux, nil
}

func validPage(page string) bool {
	// Only send supported portfolio queries to the service.
	return slices.Contains([]string{"Overview", "Holdings", "Watchlist", "Transactions"}, page)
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

func portfolioError(err error) apperror.Error {
	if errors.Is(err, context.DeadlineExceeded) {
		return apperror.New(http.StatusGatewayTimeout, "Portfolio request timed out")
	}
	return apperror.New(http.StatusBadGateway, "Portfolio unavailable")
}

func unavailable(w http.ResponseWriter, err error) {
	public := portfolioError(err)
	http.Error(w, public.StatusMessage, public.StatusCode)
}

func validHoldings(positions []core.Position, assets []core.Asset) bool {
	return len(positions) > 0 && len(assets) == len(positions)
}

func validTrend(trend *core.Trend, period string) bool {
	return trend != nil && trend.Range == period && len(trend.Samples) > 0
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
		if r.URL.Path != core.LoadTrendPath && !validPage(page) {
			http.Error(w, "unknown page", http.StatusBadRequest)
			return
		}

		var payload []byte
		var err error

		switch r.URL.Path {
		case core.LoadSummaryPath:
			var summary *core.PortfolioSummary
			summary, err = core.LoadSummary(ctx, client, core.SummaryQuery{Page: page})
			if err == nil && summary.Page == page && validHoldings(summary.Positions, summary.Assets) {
				payload, err = json.Marshal(summary)
			}

		case core.LoadTrendPath:
			period := q.Get("range")
			if !validRange(period) {
				http.Error(w, "unknown chart range", http.StatusBadRequest)
				return
			}
			var trend *core.Trend
			trend, err = core.LoadTrend(ctx, client, core.TrendQuery{Range: period})
			if err == nil && validTrend(trend, period) {
				payload, err = json.Marshal(trend)
			}

		case core.LoadPortfolioPath:
			// Keep the full snapshot API for callers outside the dashboard.
			period, filter, ok := viewOptions(q)
			if !ok {
				http.Error(w, "unknown chart range or filter", http.StatusBadRequest)
				return
			}
			var state *core.Portfolio
			state, err = core.LoadPortfolio(ctx, client, core.PortfolioQuery{Page: page, Range: period})
			if err == nil && state.Page == page && validTrend(state.Trend, period) &&
				validHoldings(state.Positions, state.Assets) {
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

func watchlistAPI(client *data.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		input, ok := portfolio.ReadWatchlistUpdate(w, r)
		if !ok {
			return
		}

		updated, err := data.Post[core.WatchlistUpdate](r.Context(), client, core.UpdateWatchlistPath, input)
		if err != nil || *updated != input {
			unavailable(w, err)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(updated)
	}
}
