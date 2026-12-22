//go:build portfolio

// Package api serves the sample portfolio over HTTP.
package api

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"

	renderer "vue-go-ssr/apps/dashboard/dist-go"
	assets "vue-go-ssr/apps/portfolio-service"
	portfolio "vue-go-ssr/apps/portfolio-service/src"
)

type queries interface {
	Load(renderer.PortfolioQuery) (*renderer.Portfolio, error)
	Summary(renderer.SummaryQuery) (*renderer.PortfolioSummary, error)
	Trend(renderer.TrendQuery) (*renderer.Trend, error)
}

// Handler keeps the in-memory fixture for isolated loader benchmarks.
func Handler() (http.Handler, error) {
	var demo portfolio.Dataset
	if err := json.Unmarshal(assets.Dataset, &demo); err != nil {
		return nil, err
	}
	return routes(&demo), nil
}

func routes(demo queries) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc(renderer.LoadSummaryPath, queryHandler(func(q url.Values) (*renderer.PortfolioSummary, error) {
		return demo.Summary(renderer.SummaryQuery{Page: q.Get("page")})
	}))
	mux.HandleFunc(renderer.LoadTrendPath, queryHandler(func(q url.Values) (*renderer.Trend, error) {
		return demo.Trend(renderer.TrendQuery{Range: q.Get("range")})
	}))
	mux.HandleFunc(renderer.LoadPortfolioPath, queryHandler(func(q url.Values) (*renderer.Portfolio, error) {
		return demo.Load(renderer.PortfolioQuery{Page: q.Get("page"), Range: q.Get("range")})
	}))
	return mux
}

func queryHandler[T any](load func(url.Values) (*T, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", "GET")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		state, err := load(r.URL.Query())
		if errors.Is(err, errStore) {
			log.Print(err)
			http.Error(w, errStore.Error(), http.StatusInternalServerError)
			return
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if err := json.NewEncoder(w).Encode(state); err != nil {
			log.Print(err)
		}
	}
}
