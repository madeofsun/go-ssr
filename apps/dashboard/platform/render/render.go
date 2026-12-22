package render

import (
	"context"
	"fmt"

	"vue-go-ssr/apps/dashboard/dist-go"
	core "vue-go-ssr/apps/dashboard/dist-go/core"
	"vue-go-ssr/go/data"
	"vue-go-ssr/go/ssr"
)

type Document struct {
	HTML   string
	Status string
	Setup  map[string]any
}

// Page collects the shared root's HTML, Teleport destination and hydration data.
func Page(ctx context.Context, client *data.Client, state *core.Portfolio) (Document, error) {
	var out ssr.Buffer
	out.SetRequest(ctx, client)
	out.Grow(14000 + 1100*len(state.Assets))
	vueApp.RenderApp(&out, &vueApp.AppProps{InitialState: state})
	if err := out.Err(); err != nil {
		return Document{}, err
	}
	targets := out.Teleports()
	for selector := range targets {
		if selector != "#comparison-status" {
			return Document{}, fmt.Errorf("unknown dashboard Teleport target %q", selector)
		}
	}
	return Document{HTML: out.String(), Status: targets["#comparison-status"], Setup: out.SetupData()}, nil
}

// HTML is for the in-memory Overview benchmark, which has no async children.
func HTML(state *core.Portfolio) string {
	page, err := Page(context.Background(), nil, state)
	if err != nil {
		panic(err)
	}
	return page.HTML
}
