// Package native renders the compiled Vue playground.
package native

import "vue-go-ssr/go/ssr"

func Render(state ReadingList) string {
	var out ssr.Buffer
	if len(state.Books) == 0 {
		out.Grow(480)
	} else {
		out.Grow(1280 + 264*len(state.Books))
	}
	renderApp(&out, &state)
	return out.String()
}
