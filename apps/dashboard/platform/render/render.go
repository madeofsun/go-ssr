package render

import (
	"context"
	"fmt"

	renderer "vue-go-ssr/apps/dashboard/dist-go"
	"vue-go-ssr/go/data"
	"vue-go-ssr/go/ssr"
)

type Document struct {
	HTML   string
	Status string
	Setup  map[string]any
}

// Page includes Root.vue's container and placeholders for the initial loading
// status and closed dialog. The dashboard tree itself comes from Dashboard.go.vue.
func Page(ctx context.Context, client *data.Client, state *renderer.Portfolio) (Document, error) {
	var out ssr.Buffer
	out.SetRequest(ctx, client)
	out.Grow(14000 + 1100*len(state.Assets))
	out.WriteString("<div>")
	renderer.RenderDashboard(&out, state)
	if err := out.Err(); err != nil {
		return Document{}, err
	}
	out.WriteString("<!----><!----></div>")
	targets := out.Teleports()
	for selector := range targets {
		if selector != "#comparison-status" {
			return Document{}, fmt.Errorf("unknown dashboard Teleport target %q", selector)
		}
	}
	return Document{HTML: out.String(), Status: targets["#comparison-status"], Setup: out.SetupData()}, nil
}

// HTML is for the in-memory Overview benchmark, which has no async children.
func HTML(state *renderer.Portfolio) string {
	page, err := Page(context.Background(), nil, state)
	if err != nil {
		panic(err)
	}
	return page.HTML
}
