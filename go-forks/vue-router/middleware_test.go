package router

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/madeofsun/go-ssr/go-forks/pinia"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

func TestMiddlewareOrderAndRedirect(t *testing.T) {
	var calls []string
	app := &App{Client: new(data.Client), Pinia: new(pinia.Root)}
	check := func(ctx context.Context, client *data.Client, to, from *Location) (*Decision, error) {
		if current := AppFrom(ctx); current.Pinia != app.Pinia || current.Route.Path != to.Path || client != app.Client || from != nil {
			t.Fatal("wrong request context or previous route")
		}
		calls = append(calls, to.FullPath)
		return nil, nil
	}

	redirect := func(_ context.Context, _ *data.Client, to, _ *Location) (*Decision, error) {
		if to.Name != "old" || to.Params["id"] != "a/b" || to.Query["q"] != "x y+" ||
			to.Query.Get("flag") == nil || to.Query.Get("absent") != nil || to.Query["invalid"] != "%zz" {
			t.Fatalf("bad location: %+v", to)
		}
		return &Decision{Name: "new", Params: Params{"id": {to.Params["id"]}}}, nil
	}

	table := NewTable([]Record{
		{Name: "old", Pattern: "^/old/([^/]+)$", Segments: []string{"old", ":id"}, Middleware: []Middleware{check, redirect, check}},
		{Name: "new", Pattern: "^/new/([^/]+)$", Segments: []string{"new", ":id"}, Middleware: []Middleware{check}},
	})

	const query = "q=x+y%2B&q=other&flag&invalid=%zz"
	app.Route = table.Match("/old/a%2Fb")
	result, err := app.Route.Navigate(WithApp(t.Context(), app), query)
	if err != nil || result.Path != "/new/a%2Fb" || !slices.Equal(calls, []string{"/old/a%2Fb?" + query, "/new/a%2Fb"}) {
		t.Fatal(result, err, calls)
	}
}

func TestMiddlewareStopsAtFirstDecision(t *testing.T) {
	ctx := WithApp(t.Context(), &App{Pinia: new(pinia.Root)})
	failure := errors.New("failed")

	for _, tc := range []struct {
		name      string
		result    *Decision
		err, want error
	}{
		{"blocked", Allow(false), nil, nil},
		{"error", nil, failure, failure},
		{"same", &Decision{Path: "/one"}, nil, ErrLoop},
		{"cycle", &Decision{Path: "/two"}, nil, ErrLoop},
		{"external", &Decision{Path: "//example.com"}, nil, ErrRedirect},
		{"backslash", &Decision{Path: "/\\example.com"}, nil, ErrRedirect},
		{"dot", &Decision{Path: "/%2E%2e//example.com"}, nil, ErrRedirect},
		{"control", &Decision{Path: "/one\r\nLocation: /two"}, nil, ErrRedirect},
		{"missing", &Decision{Name: "three"}, nil, ErrRedirect},
		{"cancelled", &Decision{Path: "/two"}, nil, context.Canceled},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(ctx)
			defer cancel()

			first := func(_ context.Context, _ *data.Client, to, _ *Location) (*Decision, error) {
				if tc.want == context.Canceled {
					cancel()
				}
				if to.Path == "/two" {
					return &Decision{Path: "/one"}, nil
				}
				return tc.result, tc.err
			}

			unreachable := func(context.Context, *data.Client, *Location, *Location) (*Decision, error) {
				t.Fatal("middleware continued")
				return nil, nil
			}

			table := NewTable([]Record{{Name: "any", Pattern: "^/(.*)$", Segments: []string{":id(.*)"}, Middleware: []Middleware{first, unreachable}}})
			got, err := table.Match("/one").Navigate(ctx, "")
			if err != tc.want || err == nil && (got == nil || !got.Blocked) {
				t.Fatal(got, err)
			}
		})
	}
}

func TestEmptyMiddlewareParams(t *testing.T) {
	table := NewTable([]Record{
		{Name: "optional", Pattern: "^/books(?:/([^/]+))?$", Segments: []string{"books", ":id?"}},
		{Name: "all", Pattern: "^/all/(.*)$", Segments: []string{"all", ":id(.*)"}},
		{Name: "parts", Pattern: "^/docs/(.*)$", Segments: []string{"docs", ":id(.*)+"}},
	})

	for _, path := range []string{"/all/", "/docs/", "/books"} {
		value := table.Match(path).location("").Params.Get("id")
		if (value == nil) != (path == "/books") || value != nil && *value != "" {
			t.Fatal(path, value)
		}
	}
}
