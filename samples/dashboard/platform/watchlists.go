//go:build dashboard

package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"

	bolt "go.etcd.io/bbolt"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	"github.com/madeofsun/go-ssr/samples/dashboard/src/plugins"
	portfolio "github.com/madeofsun/go-ssr/samples/portfolio-service/src"
)

// Anonymous membership in the upstream demo must never seed a private list.
// Both views of an asset come from the same read transaction.
func (a *accounts) applyMembership(ctx context.Context, path string, result any) error {
	var positions []core.Position
	var assets []core.Asset
	switch state := result.(type) {
	case *core.PortfolioSummary:
		positions, assets = state.Positions, state.Assets
	case *core.Portfolio:
		positions, assets = state.Positions, state.Assets
	default:
		if path == core.LoadSummaryPath || path == core.LoadPortfolioPath {
			return errors.New("unexpected portfolio result")
		}
		return nil
	}

	user := plugins.Owner(ctx)
	if _, known := a.users[user]; !known {
		return errors.New("missing watchlist owner")
	}
	return a.db.View(func(tx *bolt.Tx) error {
		bucket := tx.Bucket([]byte("watchlist/" + user))
		watched := func(symbol string) bool {
			return bucket != nil && bucket.Get([]byte(symbol)) != nil
		}

		for i := range positions {
			positions[i].Watched = watched(positions[i].Symbol)
		}
		for i := range assets {
			assets[i].Watched = watched(assets[i].Symbol)
		}
		return nil
	})
}

func (a *accounts) saveWatchlist(client *data.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Dashboard-Action") != "watchlist" {
			http.Error(w, "missing watchlist action", http.StatusForbidden)
			return
		}
		input, ok := portfolio.ReadWatchlistUpdate(w, r)
		if !ok {
			return
		}

		user := plugins.Owner(r.Context())
		if _, known := a.users[user]; !known {
			http.Error(w, "unknown watchlist owner", http.StatusForbidden)
			return
		}

		summary, err := core.LoadSummary(r.Context(), client, core.SummaryQuery{Page: "Watchlist"})
		if err != nil || summary.Page != "Watchlist" || !validHoldings(summary.Positions, summary.Assets) {
			unavailable(w, err)
			return
		}
		knownPosition := slices.ContainsFunc(summary.Positions, func(p core.Position) bool { return p.Symbol == input.Symbol })
		knownAsset := slices.ContainsFunc(summary.Assets, func(a core.Asset) bool { return a.Symbol == input.Symbol })
		if !knownPosition || !knownAsset {
			http.Error(w, "unknown watchlist asset", http.StatusBadRequest)
			return
		}

		if err := a.setWatched(user, input); err != nil {
			http.Error(w, "watchlist unavailable", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(input)
	}
}

func (a *accounts) setWatched(user string, update core.WatchlistUpdate) error {
	return a.db.Update(func(tx *bolt.Tx) error {
		bucket, err := tx.CreateBucketIfNotExists([]byte("watchlist/" + user))
		if err != nil {
			return err
		}

		key := []byte(update.Symbol)
		if update.Watched {
			return bucket.Put(key, []byte{1})
		}
		return bucket.Delete(key)
	})
}
