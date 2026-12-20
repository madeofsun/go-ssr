// Package render renders the compiled Vue playground.
package render

import (
	renderer "vue-go-ssr/apps/playground/dist-go"
	"vue-go-ssr/go/ssr"
)

func HTML(state renderer.ReadingList) string {
	var out ssr.Buffer
	if len(state.Books) == 0 {
		out.Grow(480)
	} else {
		out.Grow(1280 + 264*len(state.Books))
	}
	renderer.RenderApp(&out, &state)
	return out.String()
}
