package render

import (
	"context"

	"vue-go-ssr/apps/dashboard/dist-go"
	core "vue-go-ssr/apps/dashboard/dist-go/core"
	stores "vue-go-ssr/apps/dashboard/dist-go/stores"
	"vue-go-ssr/packages/runtime/go/ssr"
)

func Page(out *ssr.Buffer) {
	state := stores.UsePortfolioStore(&out.Pinia).State.Model
	out.Grow(14000 + 1100*len(state.Assets))
	vueApp.RenderApp(out)
}

// HTML is for the in-memory Overview benchmark, which has no async children.
func HTML(state *core.Portfolio) string {
	out := ssr.Buffer{Route: vueApp.MatchRoute("/")}
	out.SetRequest(context.Background(), nil)
	stores.SeedPortfolioStore(&out.Pinia, &stores.PortfolioStoreState{Model: state})
	Page(&out)
	if err := out.Err(); err != nil {
		panic(err)
	}
	return out.String()
}
