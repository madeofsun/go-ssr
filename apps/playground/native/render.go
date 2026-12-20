// Package native supplies typed setup values to the generated templates.
package native

import "vue-go-ssr/go/ssr"

type ReadingList struct {
	Books []Book `json:"books"`
}

type Book struct {
	ID     string                `json:"id"`
	Title  string                `json:"title"`
	Author ssr.Optional[*string] `json:"author"`
	Read   bool                  `json:"read"`
}

// Render supplies the initial ref and computed values from App.vue's setup.
func Render(state ReadingList) string {
	var out ssr.Buffer
	out.Grow(192 + 128*len(state.Books))
	renderApp(&out, AppBindings{
		Props:      &state,
		UnreadOnly: false,
		Books:      state.Books,
	})
	return out.String()
}
