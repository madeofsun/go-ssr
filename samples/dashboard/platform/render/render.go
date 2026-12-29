package render

import (
	"context"

	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
	"github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	stores "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/stores"
	"github.com/madeofsun/go-ssr/samples/dashboard/src/plugins"
)

func Page(out *ssr.Buffer) {
	state := stores.UsePortfolioStore(&out.Pinia).State.Model
	out.Grow(14000 + 1100*len(state.Assets))
	vueApp.RenderApp(out)
}

// Model adds the dashboard's mutable view choices to an immutable query result.
func Model(snapshot *core.PortfolioSnapshot) *core.Portfolio {
	return &core.Portfolio{
		Positions: snapshot.Positions, Cash: snapshot.Cash, Balance: snapshot.Balance, Assets: snapshot.Assets,
		Trades: snapshot.Trades, Segments: snapshot.Segments, Donut: snapshot.Donut, SelectedRange: snapshot.SelectedRange,
		Trend: snapshot.Trend, Ranges: snapshot.Ranges, Page: snapshot.Page, Unread: snapshot.Unread,
		Filter: "All", Compared: []string{},
	}
}

// HTML is for the in-memory Overview benchmark, which has no async children.
func HTML(state *core.Portfolio) string {
	out := ssr.Buffer{Route: vueApp.MatchRoute("/")}
	ctx := context.Background()
	out.SetRequest(ssr.WithServices(ctx, plugins.Account(ctx)), nil)
	stores.SeedPortfolioStore(&out.Pinia, &stores.PortfolioStoreState{Model: state})
	Page(&out)
	if err := out.Err(); err != nil {
		panic(err)
	}
	return out.String()
}
