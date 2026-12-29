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
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	stores "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/stores"
	"github.com/madeofsun/go-ssr/samples/dashboard/platform/render"
)

type loader func(context.Context, core.PortfolioQuery) (*core.PortfolioSnapshot, error)

// The benchmark and fixture tests provide an already loaded snapshot.
// Live requests prefetch through the same query in the shared route loader.
func dashboard(load loader) (*http.ServeMux, error) {
	return dashboardWithClient(load, nil)
}

const maxComparisons = 3

func validateComparison(query url.Values) error {
	if !query.Has("compare") {
		return nil
	}

	symbols := strings.SplitN(query.Get("compare"), ",", maxComparisons+1)
	if len(query["compare"]) != 1 || len(symbols) > maxComparisons {
		return errors.New("choose up to three assets")
	}
	for i, symbol := range symbols {
		if symbol == "" || slices.Contains(symbols[:i], symbol) {
			return errors.New("unknown or duplicate asset")
		}
	}
	return nil
}

func dashboardWithClient(fixture loader, upstream *data.Client) (*http.ServeMux, error) {
	handlers, err := platform.NewHandlers(clientAssets, platform.HandlerOptions{
		Match: func(path string) *router.Route {
			// The standalone client starts on Overview using memory history.
			if path == "/client" {
				path = "/"
			}
			return vueApp.MatchRoute(path)
		},
		DataClient: upstream,
		ErrorPage:  vueApp.ErrorPage,
		Plugins:    vueApp.Plugins(),
		Prepare: func(w http.ResponseWriter, r *http.Request, page *platform.Page) bool {
			if r.URL.Path == "/client" {
				page.ClientOnly()
				return false
			}
			query, parseErr := url.ParseQuery(r.URL.RawQuery)
			period, _, ok := viewOptions(query)
			if parseErr != nil || !ok {
				page.WriteError(apperror.New(http.StatusBadRequest, "Unknown chart range or filter"))
				return false
			}

			if err := validateComparison(query); err != nil {
				page.WriteError(apperror.New(http.StatusBadRequest, err.Error()))
				return false
			}

			page.OnError = func(_ http.ResponseWriter, err error) {
				page.WriteError(portfolioError(err))
			}
			if fixture != nil {
				params := core.PortfolioQuery{Page: page.Out.Route.Name, Range: period}
				model, err := fixture(r.Context(), params)
				if err != nil || model == nil || len(model.Positions) == 0 {
					page.WriteError(portfolioError(err))
					return false
				}
				colada.Ensure(page.Out.QueryCache(), core.PortfolioQueryOptions(&params)).Seed(model)
			}
			return true
		},
		Document: func(w http.ResponseWriter, r *http.Request, page *platform.Page) {
			route := page.Out.Route
			query := r.URL.Query()
			period, filter, _ := viewOptions(query)
			params := core.PortfolioQuery{Page: route.Name, Range: period}
			entry := colada.Ensure(page.Out.QueryCache(), core.PortfolioQueryOptions(&params))
			snapshot, ok := entry.Get()
			if !ok || snapshot == nil || snapshot.Page != route.Name || snapshot.SelectedRange != period ||
				!validHoldings(snapshot.Positions, snapshot.Assets) {
				page.WriteError(portfolioError(nil))
				return
			}

			state := render.Model(snapshot)
			state.Filter = filter
			state.Hidden = query.Get("hidden") == "1"

			// A later navigation can legitimately drop a retired symbol.
			// Only initial links require every selection to still exist.
			if query.Has("compare") {
				state.Compared = strings.Split(query.Get("compare"), ",")
				for _, symbol := range state.Compared {
					if !slices.ContainsFunc(state.Positions, func(p core.Position) bool { return p.Symbol == symbol }) {
						page.WriteError(apperror.New(http.StatusBadRequest, "unknown or duplicate asset"))
						return
					}
				}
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
		},
	})
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	if handlers.Assets != nil {
		mux.Handle("/assets/", handlers.Assets)
	}
	mux.Handle("/api/navigation/client", http.NotFoundHandler())
	mux.Handle("/api/navigation/", http.StripPrefix("/api/navigation", handlers.Navigation))
	mux.Handle("/", handlers.Document)
	return mux, nil
}
