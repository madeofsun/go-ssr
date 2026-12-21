//go:build portfolio

// Package api serves the sample portfolio over HTTP.
package api

import (
	"encoding/json"
	"log"
	"net/http"
	"net/url"

	renderer "vue-go-ssr/apps/dashboard/dist-go"
	assets "vue-go-ssr/apps/portfolio-service"
	portfolio "vue-go-ssr/apps/portfolio-service/src"
)

// Handler loads the embedded dataset once and handles all portfolio queries.
func Handler() (http.Handler, error) {
	var demo portfolio.Dataset
	if err := json.Unmarshal(assets.Dataset, &demo); err != nil {
		return nil, err
	}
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
	return mux, nil
}

func queryHandler[T any](load func(url.Values) (*T, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", "GET")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		state, err := load(r.URL.Query())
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
