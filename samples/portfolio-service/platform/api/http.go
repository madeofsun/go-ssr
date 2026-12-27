//go:build portfolio

// Package api serves the sample portfolio over HTTP.
package api

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"sync"

	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	assets "github.com/madeofsun/go-ssr/samples/portfolio-service"
	portfolio "github.com/madeofsun/go-ssr/samples/portfolio-service/src"
)

type queries interface {
	Load(core.PortfolioQuery) (*core.Portfolio, error)
	Summary(core.SummaryQuery) (*core.PortfolioSummary, error)
	Trend(core.TrendQuery) (*core.Trend, error)
}

// Handler serves an isolated, in-memory sample portfolio.
func Handler() (http.Handler, error) {
	var demo portfolio.Dataset
	if err := json.Unmarshal(assets.Dataset, &demo); err != nil {
		return nil, err
	}
	var mu sync.RWMutex
	write := func(input core.WatchlistUpdate) error {
		mu.Lock()
		defer mu.Unlock()

		state, err := portfolio.SetWatched(demo.State, input)
		if err != nil {
			return err
		}
		demo.State = state
		return nil
	}

	snapshot := func() queries {
		mu.RLock()
		defer mu.RUnlock()
		current := demo
		return &current
	}
	return routes(snapshot, write), nil
}

func routes(snapshot func() queries, write func(core.WatchlistUpdate) error) *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc(core.LoadSummaryPath, queryHandler(func(q url.Values) (*core.PortfolioSummary, error) {
		return snapshot().Summary(core.SummaryQuery{Page: q.Get("page")})
	}))
	mux.HandleFunc(core.LoadTrendPath, queryHandler(func(q url.Values) (*core.Trend, error) {
		return snapshot().Trend(core.TrendQuery{Range: q.Get("range")})
	}))
	mux.HandleFunc(core.LoadPortfolioPath, queryHandler(func(q url.Values) (*core.Portfolio, error) {
		return snapshot().Load(core.PortfolioQuery{Page: q.Get("page"), Range: q.Get("range")})
	}))
	mux.HandleFunc(core.UpdateWatchlistPath, watchlistHandler(write))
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

func watchlistHandler(write func(core.WatchlistUpdate) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		input, ok := portfolio.ReadWatchlistUpdate(w, r)
		if !ok {
			return
		}

		if err := write(input); err != nil {
			if errors.Is(err, errStore) {
				log.Print(err)
				http.Error(w, errStore.Error(), http.StatusInternalServerError)
				return
			}
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(input); err != nil {
			log.Print(err)
		}
	}
}
