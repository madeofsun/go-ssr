//go:build playground

package main

import (
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"path"
	"slices"
	"strings"

	"github.com/madeofsun/go-ssr/internal/notices"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
	"github.com/madeofsun/go-ssr/samples/playground/.go-ssr/go"
	core "github.com/madeofsun/go-ssr/samples/playground/.go-ssr/go/core"
	"github.com/madeofsun/go-ssr/samples/playground/platform/render"
	"github.com/madeofsun/go-ssr/tests/fixtures"
)

func playground() (http.Handler, error) {
	names, err := fs.Glob(fixtures.Files, "*.json")
	if err != nil {
		return nil, err
	}

	type shelf struct {
		state   core.ReadingList
		payload platform.State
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
		payload, err := platform.PublicState(state)
		if err != nil {
			return nil, err
		}

		name := strings.TrimSuffix(path.Base(file), ".json")
		shelves[name] = shelf{state, payload}
	}

	return platform.New(clientAssets, func(w http.ResponseWriter, r *http.Request, page *platform.Page) {
		if r.URL.EscapedPath() == "/" {
			http.Redirect(w, r, "/reading", http.StatusFound)
			return
		}

		if !page.Match(vueApp.MatchRoute) || !page.Navigate(nil) {
			return
		}

		route := page.Out.Route
		data, ok := shelves[route.Params["shelf"]]
		if !ok {
			http.NotFound(w, r)
			return
		}

		id, bookRoute := route.Params["id"]
		missingBook := bookRoute && !slices.ContainsFunc(data.state.Books, func(b core.Book) bool { return b.ID == id })
		if route.Name == "notFound" || missingBook {
			page.Status = http.StatusNotFound
		}

		page.State = data.payload
		page.Render(func(out *ssr.Buffer) { render.Page(out, data.state) })
	})
}

func main() {
	addr := flag.String("addr", "127.0.0.1:4174", "HTTP listen address")
	if notices.ParseFlags() {
		return
	}

	handler, err := playground()
	if err != nil {
		log.Fatal(err)
	}
	log.Fatal(platform.Serve(*addr, handler))
}
