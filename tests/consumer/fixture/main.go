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

	mux, err := platform.New(client, func(w http.ResponseWriter, r *http.Request, page *platform.Page) {
		if page.Match(vueApp.MatchRoute) && page.Navigate(nil) {
			page.Render(vueApp.RenderApp)
		}
	})
	if err != nil {
		log.Fatal(err)
	}
	log.Fatal(platform.Serve(*addr, mux))
}
