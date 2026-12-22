// Package render renders the compiled Vue playground.
package render

import (
	"context"
	"errors"

	"vue-go-ssr/apps/playground/dist-go"
	core "vue-go-ssr/apps/playground/dist-go/core"
	"vue-go-ssr/go/ssr"
)

func render(out *ssr.Buffer, state core.ReadingList) {
	if len(state.Books) == 0 {
		out.Grow(480)
	} else {
		out.Grow(1280 + 264*len(state.Books))
	}
	vueApp.RenderApp(out, &state)
}

func Page(out *ssr.Buffer, state core.ReadingList) (string, map[string]any) {
	render(out, state)
	return out.String(), out.Pinia.State()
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
	render(&out, state)
	return out.String(), out.Err()
}
