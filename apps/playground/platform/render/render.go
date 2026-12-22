// Package render renders the compiled Vue playground.
package render

import (
	"vue-go-ssr/apps/playground/dist-go"
	core "vue-go-ssr/apps/playground/dist-go/core"
	"vue-go-ssr/go/router"
	"vue-go-ssr/go/ssr"
)

func render(out *ssr.Buffer, state core.ReadingList) {
	if len(state.Books) == 0 {
		out.Grow(480)
	} else {
		out.Grow(1280 + 264*len(state.Books))
	}
	vueApp.RenderApp(out, &state)
}

func Page(state core.ReadingList, route *router.Route) (string, map[string]any) {
	out := ssr.Buffer{Route: route}
	render(&out, state)
	return out.String(), out.Pinia.State()
}

func HTML(state core.ReadingList) string {
	out := ssr.Buffer{Route: vueApp.MatchRoute("/reading")}
	render(&out, state)
	return out.String()
}
