//go:build dashboard

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"strings"

	assets "vue-go-ssr/apps/dashboard"
	renderer "vue-go-ssr/apps/dashboard/dist-go"
	"vue-go-ssr/apps/dashboard/platform/render"
	static "vue-go-ssr/go/assets"
)

type loader func(context.Context, renderer.PortfolioQuery) (*renderer.Portfolio, error)

func dashboard(load loader) (*http.ServeMux, error) {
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
	if !hasState || !hasHTML {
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
		state, err := load(r.Context(), renderer.PortfolioQuery{Page: page, Range: period})
		if r.Context().Err() != nil {
			return
		}
		if err != nil || state == nil || state.Page != page || state.Trend == nil || state.Trend.Range != period ||
			len(state.Positions) == 0 || len(state.Assets) != len(state.Positions) || len(state.Trend.Samples) == 0 {
			unavailable(w, err)
			return
		}
		state.Filter = filter
		state.Hidden = query.Get("hidden") == "1"
		payload, err := json.Marshal(state)
		if err != nil {
			http.Error(w, "cannot prepare public state", 500)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		// encoding/json escapes <, > and & by default, including </script>.
		fmt.Fprint(w, before, `<script type="application/json" id="portfolio">`, string(payload),
			`</script>`, mount, render.HTML(state), after)
	})
	return mux, nil
}
