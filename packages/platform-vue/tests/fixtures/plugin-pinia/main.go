package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing/fstest"

	"github.com/madeofsun/go-ssr/go-forks/pinia"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

type counter struct {
	Count int `json:"count"`
}

func main() {
	adapter := platform.Plugin{Name: "external-pinia", Setup: func(ctx *platform.PluginContext) (platform.Services, error) {
		root := &pinia.Root{}
		if err := ctx.Publish("fixture:setup", map[string]string{"greeting": "</script><script>window.injected = true</script>"}); err != nil {
			return nil, err
		}
		return platform.Services{"externalPinia": root}, ctx.AfterRender("external-pinia:stores", func() (any, error) {
			return root.State(), ctx.Err()
		})
	}}

	routes := router.NewTable([]router.Record{{Name: "home", Pattern: "^/$"}})
	shell := platform.Embedded(fstest.MapFS{
		"dist/client/index.html":       {Data: []byte(`<!--app-state--><div id="app"><!--app-html--></div>`)},
		"dist/client/asset-index.json": {Data: []byte("{}")},
	})
	handlers, err := platform.NewHandlers(shell, platform.HandlerOptions{
		Match:   routes.Match,
		Plugins: []platform.Plugin{adapter},
		Document: func(_ http.ResponseWriter, _ *http.Request, page *platform.Page) {
			page.Dehydrate = func(state *platform.Hydration) { state.Stores = nil }
			page.Render(func(out *ssr.Buffer) {
				root := out.Service("externalPinia").(*pinia.Root)
				store := pinia.Use(root, "counter", func() *counter { return &counter{Count: 7} }, func(state *counter) *counter { return state })
				fmt.Fprintf(out, "<p>%d</p>", store.Count)
			})
		},
	})
	if err != nil {
		panic(err)
	}

	response := httptest.NewRecorder()
	handlers.Document.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))
	fmt.Print(response.Body.String())
}
