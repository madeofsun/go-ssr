//go:build playground

package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"path"
	"slices"
	"strings"
	"time"

	"vue-go-ssr/apps/playground/dist-go"
	core "vue-go-ssr/apps/playground/dist-go/core"
	"vue-go-ssr/apps/playground/platform/render"
	"vue-go-ssr/go/ssr"
	"vue-go-ssr/tests/fixtures"
)

func playground() (http.Handler, error) {
	shell, bundles, err := clientAssets()
	if err != nil {
		return nil, err
	}
	head, rest, hasHTML := strings.Cut(string(shell), "<!--app-html-->")
	middle, rest, hasState := strings.Cut(rest, "<!--app-state-->")
	beforeStores, tail, hasStores := strings.Cut(rest, "<!--pinia-state-->")
	if !hasHTML || !hasState || !hasStores {
		return nil, fmt.Errorf("missing SSR or state marker in Vite page shell")
	}

	mux := http.NewServeMux()
	if bundles != nil {
		mux.Handle("/assets/", bundles)
	}

	names, err := fs.Glob(fixtures.Files, "*.json")
	if err != nil {
		return nil, err
	}
	type shelf struct {
		state core.ReadingList
		end   string
	}
	shelves := make(map[string]shelf, len(names))
	for _, file := range names {
		data, err := fixtures.Files.ReadFile(file)
		if err != nil {
			return nil, err
		}
		var state core.ReadingList
		if err := ssr.UnmarshalFresh(data, &state); err != nil {
			return nil, fmt.Errorf("%s: %w", file, err)
		}
		// Only declared public state belongs in the page. The generated JSON
		// encoder omits undefined keys and escapes script terminators.
		safeJSON, err := json.Marshal(state)
		if err != nil {
			return nil, err
		}
		end := middle + string(safeJSON) + beforeStores
		name := strings.TrimSuffix(path.Base(file), ".json")
		shelves[name] = shelf{state, end}
	}

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		var access *accessLog
		if logRequests {
			access = &accessLog{start: time.Now()}
			ctx = access.trace.WithContext(ctx)
			defer access.write(r)
		}

		if r.URL.EscapedPath() == "/" {
			http.Redirect(w, r, "/reading", http.StatusFound)
			return
		}
		route := vueApp.MatchRoute(r.URL.EscapedPath())
		if route == nil {
			http.NotFound(w, r)
			return
		}
		out := &ssr.Buffer{Route: route}
		ctx = out.SetRequest(ctx, nil)
		decision, err := route.Navigate(ctx, r.URL.RawQuery)
		if err != nil {
			http.Error(w, "Navigation failed", http.StatusInternalServerError)
			return
		}
		if decision != nil {
			if decision.Blocked {
				w.WriteHeader(http.StatusForbidden)
			} else {
				w.Header().Set("Location", decision.Path)
				w.WriteHeader(http.StatusFound)
			}
			return
		}

		data, ok := shelves[route.Params["shelf"]]
		if !ok {
			http.NotFound(w, r)
			return
		}

		if logRequests {
			access.renderStart = time.Now()
		}
		html, stores := render.Page(out, data.state)
		if logRequests {
			access.renderEnd = time.Now()
		}

		payload, err := json.Marshal(stores)
		if err != nil {
			http.Error(w, "cannot prepare store data", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		id, bookRoute := route.Params["id"]
		missingBook := bookRoute && !slices.ContainsFunc(data.state.Books, func(b core.Book) bool { return b.ID == id })
		if route.Name == "notFound" || missingBook {
			w.WriteHeader(http.StatusNotFound)
		}
		fmt.Fprint(w, head, html, data.end, string(payload), tail)
	})
	return mux, nil
}

func main() {
	addr := flag.String("addr", "127.0.0.1:4174", "HTTP listen address")
	flag.Parse()
	handler, err := playground()
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("http://%s\n", listener.Addr())
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(server.Serve(listener))
}
