//go:build dashboard

package main

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strings"

	platform "github.com/madeofsun/go-ssr/packages/platform/go"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/samples/dashboard/dist-go"
	core "github.com/madeofsun/go-ssr/samples/dashboard/dist-go/core"
	stores "github.com/madeofsun/go-ssr/samples/dashboard/dist-go/stores"
	"github.com/madeofsun/go-ssr/samples/dashboard/platform/render"
)

type loader func(context.Context, core.PortfolioQuery) (*core.Portfolio, error)

// The benchmark and fixture tests provide an already loaded snapshot.
// Live requests initialize Pinia exclusively in shared route middleware.
func dashboard(load loader) (*http.ServeMux, error) {
	return dashboardWithClient(load, nil)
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
		if fixture != nil {
			model, err := fixture(r.Context(), core.PortfolioQuery{Page: route.Name, Range: period})
			if err != nil || model == nil || len(model.Positions) == 0 {
				unavailable(w, err)
				return
			}
			stores.SeedPortfolioStore(&page.Out.Pinia, &stores.PortfolioStoreState{Model: model})
		}

		if !page.Navigate(upstream) {
			return
		}

		state := stores.UsePortfolioStore(&page.Out.Pinia).State.Model
		if state.Page != route.Name || state.SelectedRange != period ||
			len(state.Positions) == 0 || len(state.Assets) != len(state.Positions) {
			unavailable(w, nil)
			return
		}
		state.Filter = filter
		state.Hidden = query.Get("hidden") == "1"
		// Selection belongs to this view. Never forward it to the service.
		if query.Has("compare") {
			symbols := strings.SplitN(query.Get("compare"), ",", 4)
			if len(query["compare"]) != 1 || len(symbols) > 3 {
				http.Error(w, "choose up to three assets", http.StatusBadRequest)
				return
			}
			for i, symbol := range symbols {
				if symbol == "" || slices.Contains(symbols[:i], symbol) || !slices.ContainsFunc(state.Positions,
					func(p core.Position) bool { return p.Symbol == symbol }) {
					http.Error(w, "unknown or duplicate asset", http.StatusBadRequest)
					return
				}
			}
			state.Compared = symbols
		}

		page.Render(render.Page)
	})
}
