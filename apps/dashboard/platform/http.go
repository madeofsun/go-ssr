//go:build dashboard

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"slices"
	"strings"

	assets "vue-go-ssr/apps/dashboard"
	core "vue-go-ssr/apps/dashboard/dist-go/core"
	stores "vue-go-ssr/apps/dashboard/dist-go/stores"
	"vue-go-ssr/apps/dashboard/platform/render"
	static "vue-go-ssr/go/assets"
	"vue-go-ssr/go/data"
	"vue-go-ssr/go/pinia"
	"vue-go-ssr/go/ssr"
)

type loader func(context.Context, core.PortfolioQuery) (*core.Portfolio, error)

func dashboard(load loader) (*http.ServeMux, error) {
	return dashboardWithClient(func(ctx context.Context, _ *data.Client, root *pinia.Root, q *core.PortfolioQuery) (*stores.PortfolioStoreState, error) {
		model, err := load(ctx, *q)
		if err != nil || model == nil {
			return nil, err
		}
		state := &stores.PortfolioStoreState{Model: model}
		stores.SeedPortfolioStore(root, state)
		return state, nil
	}, nil)
}

type initializer func(context.Context, *data.Client, *pinia.Root, *core.PortfolioQuery) (*stores.PortfolioStoreState, error)

func dashboardWithClient(initialize initializer, upstream *data.Client) (*http.ServeMux, error) {
	client, err := fs.Sub(assets.Files, "dist/client")
	if err != nil {
		return nil, err
	}
	shell, err := fs.ReadFile(client, "index.html")
	if err != nil {
		return nil, err
	}
	before, mount, hasState := strings.Cut(string(shell), "<!--app-state-->")
	mount, after, hasHTML := strings.Cut(mount, "<!--app-html-->")
	status, after, hasStatus := strings.Cut(after, "<!--app-status-->")
	if !hasState || !hasHTML || !hasStatus {
		return nil, fmt.Errorf("missing dashboard mount point")
	}
	bundles, err := static.New(client)
	if err != nil {
		return nil, err
	}
	mux := http.NewServeMux()
	mux.Handle("/assets/", bundles)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		if r.URL.Path == "/client" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(shell)
			return
		}
		page, ok := pages[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		query := r.URL.Query()
		period, filter, ok := viewOptions(query)
		if !ok {
			http.Error(w, "unknown chart range or filter", http.StatusBadRequest)
			return
		}
		var out ssr.Buffer
		initial, err := initialize(r.Context(), upstream, &out.Pinia, &core.PortfolioQuery{Page: page, Range: period})
		if r.Context().Err() != nil {
			return
		}
		if err != nil || initial == nil || initial.Model == nil {
			unavailable(w, err)
			return
		}
		state := initial.Model
		if state.Page != page || state.SelectedRange != period ||
			len(state.Positions) == 0 || len(state.Assets) != len(state.Positions) {
			unavailable(w, err)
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
		doc, err := render.Page(r.Context(), upstream, &out)
		if r.Context().Err() != nil {
			return
		}
		if err != nil {
			unavailable(w, err)
			return
		}
		var setup string
		if doc.Setup != nil {
			raw, err := json.Marshal(doc.Setup)
			if err != nil {
				http.Error(w, "cannot prepare setup data", 500)
				return
			}
			setup = `<script type="application/json" id="setup-data">` + string(raw) + `</script>`
		}
		payload, err := json.Marshal(doc.Stores)
		if err != nil {
			http.Error(w, "cannot prepare public state", 500)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		// encoding/json escapes <, > and & by default, including </script>.
		fmt.Fprint(w, before, `<script type="application/json" id="pinia-state">`, string(payload),
			`</script>`, setup, mount, doc.HTML, status, doc.Status, after)
	})
	return mux, nil
}
