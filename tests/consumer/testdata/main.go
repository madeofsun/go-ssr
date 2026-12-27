package main

import (
	"embed"
	"fmt"
	"log"
	"net/http"

	"example.com/hello/.go-ssr/go"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
)

//go:embed dist/client
var files embed.FS

func main() {
	handlers, err := platform.NewHandlers(platform.Embedded(files), platform.HandlerOptions{
		Match: vueApp.MatchRoute,
		Document: func(w http.ResponseWriter, r *http.Request, page *platform.Page) {
			page.Render(vueApp.RenderApp)
		},
		NavigationData: func(r *http.Request, page *platform.Page) (any, error) {
			return map[string]string{"path": page.Out.Route.Path}, nil
		},
	})
	if err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "ok")
	})
	mux.Handle("/assets/", handlers.Assets)
	mux.Handle("/navigation/", requireSession(http.StripPrefix("/navigation", handlers.Navigation)))
	mux.Handle("/", requireSession(handlers.Document))

	log.Fatal(platform.Serve("127.0.0.1:0", mux))
}

func requireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer fixture-session" {
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(http.StatusUnauthorized)
			return
		}

		next.ServeHTTP(w, r)
	})
}
