package main

import (
	"embed"
	"log"
	"net/http"

	"example.com/hello/dist-go"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
)

//go:embed dist/client
var files embed.FS

func main() {
	mux, err := platform.New(platform.Embedded(files), func(w http.ResponseWriter, r *http.Request, page *platform.Page) {
		if page.Match(vueApp.MatchRoute) && page.Navigate(nil) {
			page.Render(vueApp.RenderApp)
		}
	})
	if err != nil {
		log.Fatal(err)
	}

	log.Fatal(platform.Serve("127.0.0.1:0", mux))
}
