// Package native renders the compiled Vue playground.
package native

import "vue-go-ssr/go/ssr"

func Render(state ReadingList) string {
	var out ssr.Buffer
	out.Grow(192 + 128*len(state.Books))
	renderApp(&out, &state)
	return out.String()
}
