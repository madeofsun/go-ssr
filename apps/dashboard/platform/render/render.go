package render

import (
	"context"
	"fmt"

	"vue-go-ssr/apps/dashboard/dist-go"
	core "vue-go-ssr/apps/dashboard/dist-go/core"
	stores "vue-go-ssr/apps/dashboard/dist-go/stores"
	"vue-go-ssr/go/ssr"
)

type Document struct {
	HTML   string
	Status string
	Setup  map[string]any
	Stores map[string]any
}

// Page collects the shared root's HTML, Teleport destination and hydration data.
func Page(out *ssr.Buffer) (Document, error) {
	state := stores.UsePortfolioStore(&out.Pinia).State.Model
	out.Grow(14000 + 1100*len(state.Assets))
	vueApp.RenderApp(out)
	if err := out.Err(); err != nil {
		return Document{}, err
	}
	targets := out.Teleports()
	for selector := range targets {
		if selector != "#comparison-status" {
			return Document{}, fmt.Errorf("unknown dashboard Teleport target %q", selector)
		}
	}
	return Document{
		HTML: out.String(), Status: targets["#comparison-status"],
		Setup: out.SetupData(), Stores: out.Pinia.State(),
	}, nil
}

// HTML is for the in-memory Overview benchmark, which has no async children.
func HTML(state *core.Portfolio) string {
	out := ssr.Buffer{Route: vueApp.MatchRoute("/")}
	out.SetRequest(context.Background(), nil)
	stores.SeedPortfolioStore(&out.Pinia, &stores.PortfolioStoreState{Model: state})
	page, err := Page(&out)
	if err != nil {
		panic(err)
	}
	return page.HTML
}
