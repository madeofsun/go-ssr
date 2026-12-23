package render

import (
	"context"

	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
	"github.com/madeofsun/go-ssr/samples/dashboard/dist-go"
	core "github.com/madeofsun/go-ssr/samples/dashboard/dist-go/core"
	stores "github.com/madeofsun/go-ssr/samples/dashboard/dist-go/stores"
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
