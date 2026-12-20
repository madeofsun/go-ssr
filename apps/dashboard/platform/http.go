//go:build dashboard

package main

import (
	"context"
	"encoding/json"
	"errors"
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

func dashboard(load loader) (http.Handler, error) {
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
	pages := map[string]string{"/": "Overview", "/holdings": "Holdings", "/watchlist": "Watchlist", "/transactions": "Transactions"}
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
		query := r.URL.Query()
		api := r.URL.Path == renderer.LoadPortfolioPath
		page, ok := pages[r.URL.Path]
		if api {
			page = query.Get("page")
			ok = false
			for _, name := range pages {
				if page == name {
					ok = true
					break
				}
			}
			if !ok {
				http.Error(w, "unknown page", http.StatusBadRequest)
				return
			}
		} else if !ok {
			http.NotFound(w, r)
			return
		}
		period := query.Get("range")
		switch period {
		case "1W", "1M", "3M", "6M", "1Y", "ALL":
		case "":
			period = "6M"
		default:
			http.Error(w, "unknown chart range", http.StatusBadRequest)
			return
		}
		filter := query.Get("filter")
		switch filter {
		case "Stocks", "Crypto", "ETFs", "All":
		case "":
			filter = "All"
		default:
			http.Error(w, "unknown filter", http.StatusBadRequest)
			return
		}
		state, err := load(r.Context(), renderer.PortfolioQuery{Page: page, Range: period})
		if r.Context().Err() != nil {
			return
		}
		if errors.Is(err, context.DeadlineExceeded) {
			http.Error(w, "portfolio service timed out", http.StatusGatewayTimeout)
			return
		}
		if err != nil || state == nil || state.Page != page || state.Trend == nil || state.Trend.Range != period ||
			len(state.Positions) == 0 || len(state.Assets) != len(state.Positions) || len(state.Trend.Samples) == 0 {
			http.Error(w, "portfolio service unavailable", http.StatusBadGateway)
			return
		}
		state.Filter = filter
		state.Hidden = query.Get("hidden") == "1"
		payload, err := json.Marshal(state)
		if err != nil {
			http.Error(w, "cannot prepare public state", 500)
			return
		}
		if api {
			w.Header().Set("Content-Type", "application/json")
			w.Write(payload)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		// encoding/json escapes <, > and & by default, including </script>.
		fmt.Fprint(w, before, `<script type="application/json" id="portfolio">`, string(payload),
			`</script>`, mount, render.HTML(state), after)
	})
	return mux, nil
}
