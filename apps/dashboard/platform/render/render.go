package render

import (
	renderer "vue-go-ssr/apps/dashboard/dist-go"
	"vue-go-ssr/go/ssr"
)

// HTML includes Root.vue's container and placeholders for the loading
// status and closed dialog. The dashboard tree itself is generated from Dashboard.go.vue.
func HTML(state *renderer.Portfolio) string {
	var out ssr.Buffer
	out.Grow(14000 + 1100*len(state.Assets))
	out.WriteString("<div>")
	renderer.RenderDashboard(&out, state)
	out.WriteString("<!----><!----></div>")
	return out.String()
}
