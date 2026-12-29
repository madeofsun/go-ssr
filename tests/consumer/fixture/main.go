package main

import (
	"flag"
	"log"
	"net/http"

	"example.com/hello/.go-ssr/go"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:4173", "HTTP listen address")
	flag.Parse()

	handlers, err := platform.NewHandlers(client, platform.HandlerOptions{
		Match:     vueApp.MatchRoute,
		Plugins:   vueApp.Plugins(),
		ErrorPage: vueApp.ErrorPage,
		Document: func(w http.ResponseWriter, r *http.Request, page *platform.Page) {
			page.Render(vueApp.RenderApp)
		},
	})
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	handlers.Mount(mux)
	log.Fatal(platform.Serve(*addr, mux))
}
