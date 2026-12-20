//go:build dashboard

package main

import (
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"strings"
	"time"

	"vue-go-ssr/apps/dashboard/native"
)

//go:embed dist/client dist/data.json
var files embed.FS

func dashboard() (http.Handler, error) {
	client, err := fs.Sub(files, "dist/client")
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
	data, err := files.ReadFile("dist/data.json")
	if err != nil {
		return nil, err
	}
	var demo struct {
		State  native.Portfolio
		Trends map[string]*native.Trend
	}
	if err = json.Unmarshal(data, &demo); err != nil {
		return nil, err
	}
	mux := http.NewServeMux()
	mux.Handle("/assets/", http.FileServer(http.FS(client)))
	pages := map[string]string{"/": "Overview", "/holdings": "Holdings", "/watchlist": "Watchlist", "/transactions": "Transactions"}
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if r.URL.Path == "/client" {
			w.Write(shell)
			return
		}
		page, ok := pages[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		// Only the request-local copy changes. Fixture slices are read-only.
		state := demo.State
		state.Page = page
		query := r.URL.Query()
		if key := query.Get("range"); key != "" {
			state.Trend = demo.Trends[key]
			if state.Trend == nil {
				http.Error(w, "unknown chart range", http.StatusBadRequest)
				return
			}
		}
		switch filter := query.Get("filter"); filter {
		case "Stocks", "Crypto", "ETFs", "All":
			state.Filter = filter
		case "":
		default:
			http.Error(w, "unknown filter", http.StatusBadRequest)
			return
		}
		state.Hidden = query.Get("hidden") == "1"
		payload, err := json.Marshal(state)
		if err != nil {
			http.Error(w, "cannot prepare public state", 500)
			return
		}
		// encoding/json escapes <, > and & by default, including </script>.
		fmt.Fprint(w, before, `<script type="application/json" id="portfolio">`, string(payload),
			`</script>`, mount, native.Render(&state), after)
	})
	return mux, nil
}

func main() {
	addr := flag.String("addr", "127.0.0.1:4181", "HTTP listen address")
	flag.Parse()
	handler, err := dashboard()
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
