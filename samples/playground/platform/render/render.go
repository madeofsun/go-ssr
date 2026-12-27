// Package render renders the compiled Vue playground.
package render

import (
	"context"
	"errors"

	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
	"github.com/madeofsun/go-ssr/samples/playground/.go-ssr/go"
	core "github.com/madeofsun/go-ssr/samples/playground/.go-ssr/go/core"
)

func Page(out *ssr.Buffer, state core.ReadingList) {
	if len(state.Books) == 0 {
		out.Grow(480)
	} else {
		out.Grow(1280 + 264*len(state.Books))
	}
	vueApp.RenderApp(out, &state)
}

// The benchmark uses the same fixed URL and guard pipeline as Node.
func HTML(ctx context.Context, state core.ReadingList) (string, error) {
	out := ssr.Buffer{Route: vueApp.MatchRoute("/reading")}
	decision, err := out.Route.Navigate(out.SetRequest(ctx, nil), "")
	if err != nil {
		return "", err
	}
	if decision != nil {
		return "", errors.New("unexpected benchmark navigation decision")
	}

	Page(&out, state)
	return out.String(), out.Err()
}
