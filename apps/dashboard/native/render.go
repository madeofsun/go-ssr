package native

import "vue-go-ssr/go/ssr"

// Render includes Root.vue's container and the placeholder for its closed
// dialog. The dashboard tree itself is generated from Dashboard.go.vue.
func Render(state *Portfolio) string {
	var out ssr.Buffer
	out.Grow(14000 + 1100*len(state.Assets))
	out.WriteString("<div>")
	renderDashboard(&out, state)
	out.WriteString("<!----></div>")
	return out.String()
}
