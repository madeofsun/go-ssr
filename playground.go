//go:build playground

// Build with -tags playground after Vite produces the client assets.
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
	"path"
	"strings"
	"time"

	"vue-go-ssr/apps/playground/native"
	"vue-go-ssr/go/ssr"
)

//go:embed apps/playground/dist/client tests/fixtures/*.json
var files embed.FS

func playground() (http.Handler, error) {
	client, err := fs.Sub(files, "apps/playground/dist/client")
	if err != nil {
		return nil, err
	}
	shell, err := fs.ReadFile(client, "index.html")
	if err != nil {
		return nil, err
	}
	head, rest, hasHTML := strings.Cut(string(shell), "<!--app-html-->")
	middle, tail, hasState := strings.Cut(rest, "<!--app-state-->")
	if !hasHTML || !hasState {
		return nil, fmt.Errorf("missing SSR or state marker in Vite page shell")
	}

	mux := http.NewServeMux()
	mux.Handle("/assets/", http.FileServer(http.FS(client)))
	fixtures, err := fs.Glob(files, "tests/fixtures/*.json")
	if err != nil {
		return nil, err
	}
	for _, file := range fixtures {
		data, err := files.ReadFile(file)
		if err != nil {
			return nil, err
		}
		var state native.ReadingList
		if err := ssr.UnmarshalFresh(data, &state); err != nil {
			return nil, fmt.Errorf("%s: %w", file, err)
		}
		// Only declared public state belongs in the page. The generated JSON
		// encoder omits undefined keys and escapes script terminators.
		safeJSON, err := json.Marshal(state)
		if err != nil {
			return nil, err
		}
		end := middle + string(safeJSON) + tail
		name := strings.TrimSuffix(path.Base(file), ".json")
		mux.HandleFunc("/"+name, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprint(w, head, native.Render(state), end)
		})
	}
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		http.Redirect(w, r, "/reading", http.StatusFound)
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
