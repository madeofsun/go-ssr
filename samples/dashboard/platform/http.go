//go:build dashboard

package main

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	stores "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/stores"
	"github.com/madeofsun/go-ssr/samples/dashboard/platform/render"
)

type loader func(context.Context, core.PortfolioQuery) (*core.PortfolioSnapshot, error)

// The benchmark and fixture tests provide an already loaded snapshot.
// Live requests prefetch through the same query in shared middleware.
func dashboard(load loader) (*http.ServeMux, error) {
	return dashboardWithClient(load, nil)
}

const maxComparisons = 3

func comparisonSymbols(query url.Values, positions []core.Position) ([]string, error) {
	symbols := strings.SplitN(query.Get("compare"), ",", maxComparisons+1)
	if len(query["compare"]) != 1 || len(symbols) > maxComparisons {
		return nil, errors.New("choose up to three assets")
	}

	for i, symbol := range symbols {
		known := slices.ContainsFunc(positions, func(p core.Position) bool { return p.Symbol == symbol })
		if symbol == "" || slices.Contains(symbols[:i], symbol) || !known {
			return nil, errors.New("unknown or duplicate asset")
		}
	}
	return symbols, nil
}

func dashboardWithClient(fixture loader, upstream *data.Client) (*http.ServeMux, error) {
	return platform.New(clientAssets, func(w http.ResponseWriter, r *http.Request, page *platform.Page) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		w.Header().Set("Cache-Control", "no-store")
		if r.URL.Path == "/client" {
			page.ClientOnly()
			return
		}

		if !page.Match(vueApp.MatchRoute) {
			return
		}

		route := page.Out.Route
		query, parseErr := url.ParseQuery(r.URL.RawQuery)
		period, filter, ok := viewOptions(query)
		if parseErr != nil || !ok {
			http.Error(w, "unknown chart range or filter", http.StatusBadRequest)
			return
		}

		page.OnError = unavailable
		params := core.PortfolioQuery{Page: route.Name, Range: period}
		entry := colada.Ensure(page.Out.QueryCache(), core.PortfolioQueryOptions(&params))
		if fixture != nil {
			model, err := fixture(r.Context(), params)
			if err != nil || model == nil || len(model.Positions) == 0 {
				unavailable(w, err)
				return
			}
			entry.Seed(model)
		}

		if !page.Navigate(upstream) {
			return
		}

		snapshot, ok := entry.Get()
		if !ok || snapshot == nil || snapshot.Page != route.Name || snapshot.SelectedRange != period ||
			!validHoldings(snapshot.Positions, snapshot.Assets) {
			unavailable(w, nil)
			return
		}

		state := render.Model(snapshot)
		state.Filter = filter
		state.Hidden = query.Get("hidden") == "1"

		// Selection belongs to this view. Never forward it to the service.
		if query.Has("compare") {
			symbols, err := comparisonSymbols(query, state.Positions)
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			state.Compared = symbols
		}

		stores.SeedPortfolioStore(&page.Out.Pinia, &stores.PortfolioStoreState{Model: state})
		page.Dehydrate = func(public *platform.Hydration) {
			// Benchmark fixtures have no service clock. Keep the Go and Vue
			// response bytes stable regardless of how long each render takes.
			if fixture != nil {
				for i := range public.Queries {
					public.Queries[i].AgeMs = 0
				}
			}

			public.Stores["portfolio"] = map[string]any{"model": map[string]any{
				"filter": state.Filter, "compared": state.Compared, "hidden": state.Hidden, "drawer": state.Drawer,
			}}
		}
		page.Render(render.Page)
	})
}
