package platform

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/madeofsun/go-ssr/go-forks/pinia"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

func TestPluginsOrderByFilenameAndWaitForProviders(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		first, second := make(chan struct{}), make(chan struct{})
		var sequential []string
		provider := func(started, peer chan struct{}, key string) func(*PluginContext) (Services, error) {
			return func(*PluginContext) (Services, error) {
				close(started)
				<-peer
				return Services{key: true}, nil
			}
		}
		plan, err := planPlugins([]Plugin{
			{Filename: "1-consumer.go.ts", DependsOn: []string{"10-first", "11-second"}, Setup: func(ctx *PluginContext) (Services, error) {
				sequential = append(sequential, "consumer")
				if ctx.Service("first") != true || ctx.Service("second") != true {
					return nil, errors.New("providers have not completed")
				}
				return nil, nil
			}},
			{Filename: "3-later.go.ts", Setup: func(*PluginContext) (Services, error) {
				sequential = append(sequential, "3")
				return nil, nil
			}},
			{Filename: "02-earlier.go.ts", Setup: func(*PluginContext) (Services, error) {
				sequential = append(sequential, "2")
				return nil, nil
			}},
			{Filename: "11-second.go", Parallel: true, Setup: provider(second, first, "second")},
			{Filename: "10-first.go", Parallel: true, Setup: provider(first, second, "first")},
			{Filename: "unnumbered.go", Setup: func(*PluginContext) (Services, error) {
				sequential = append(sequential, "unnumbered")
				return nil, nil
			}},
		})
		if err != nil {
			t.Fatal(err)
		}

		ctx, cancel := context.WithCancelCause(t.Context())
		defer cancel(nil)
		if _, _, err := plan.run(ctx, cancel, &pinia.Root{}); err != nil {
			t.Fatal(err)
		}

		if want := []string{"2", "3", "unnumbered"}; !slices.Equal(slices.DeleteFunc(slices.Clone(sequential), func(s string) bool { return s == "consumer" }), want) || !slices.Contains(sequential, "consumer") {
			t.Fatalf("setup order = %v, want %v", sequential, want)
		}
	})
}

func TestNewHandlersRejectsInvalidPluginGraphs(t *testing.T) {
	setup := func(*PluginContext) (Services, error) { return nil, nil }
	for _, tc := range []struct {
		name    string
		plugins []Plugin
		want    string
	}{
		{"duplicate names", []Plugin{{Name: "same", Setup: setup}, {Name: "same", Setup: setup}}, `duplicate plugin name "same"`},
		{"missing provider", []Plugin{{Name: "consumer", DependsOn: []string{"missing"}, Setup: setup}}, `depends on missing plugin "missing"`},
		{"dependency cycle", []Plugin{
			{Name: "first", DependsOn: []string{"second"}, Setup: setup},
			{Name: "second", DependsOn: []string{"first"}, Setup: setup},
		}, "plugin dependency cycle"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := NewHandlers(Vite(strings.NewReader(template)), HandlerOptions{
				Match: func(string) *router.Route { return nil }, Document: func(http.ResponseWriter, *http.Request, *Page) {},
				Plugins: tc.plugins,
			})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error = %v, want %q", err, tc.want)
			}
		})
	}
}

func TestPluginStateAndServicesBelongToOneRequest(t *testing.T) {
	type requestKey struct{}
	type service struct{ result string }
	started := make(chan struct{}, 2)
	release := make(chan struct{})
	provider := Plugin{Filename: "pinia.go", Setup: func(ctx *PluginContext) (Services, error) {
		id := ctx.Value(requestKey{}).(string)
		view := &service{result: id}
		started <- struct{}{}
		<-release

		initial := map[string]string{"label": id}
		if err := ctx.Publish("example:setup", initial); err != nil {
			return nil, err
		}
		initial["label"] = "mutated"
		if err := ctx.AfterRender("example:rendered", func() (any, error) { return view.result, nil }); err != nil {
			return nil, err
		}
		return Services{"view": view, "private": "server credentials"}, nil
	}}
	middleware := func(ctx context.Context, _ *data.Client, _, _ *router.Location) (*router.Decision, error) {
		id := ctx.Value(requestKey{}).(string)
		if ssr.Service(ctx, "view").(*service).result != id {
			return nil, errors.New("middleware received another request's plugin service")
		}
		return nil, nil
	}
	table := router.NewTable([]router.Record{{Name: "home", Pattern: "^/$", Middleware: []router.Middleware{middleware}}})
	handlers, err := NewHandlers(Vite(strings.NewReader(template)), HandlerOptions{
		Match:   table.Match,
		Plugins: []Plugin{provider},
		Document: func(_ http.ResponseWriter, _ *http.Request, page *Page) {
			page.Render(func(out *ssr.Buffer) {
				view := out.Service("view").(*service)
				out.WriteString(view.result)
				view.result += "</script>"
			})
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	var requests sync.WaitGroup
	for _, id := range []string{"first", "second"} {
		requests.Go(func() {
			response := httptest.NewRecorder()
			ctx := context.WithValue(t.Context(), requestKey{}, id)
			handlers.Document.ServeHTTP(response, httptest.NewRequestWithContext(ctx, http.MethodGet, "/", nil))

			body := response.Body.String()
			state := fmt.Sprintf(`id="plugin-state">{"example:rendered":"%s\u003c/script\u003e","example:setup":{"label":"%s"}}</script>`, id, id)
			if response.Code != http.StatusOK || !strings.Contains(body, state) || !strings.Contains(body, "<main>"+id+"</main>") ||
				strings.Contains(body, "server credentials") || strings.Contains(body, "mutated") {
				t.Errorf("unexpected state for %s: %d %s", id, response.Code, body)
			}
		})
	}
	<-started
	<-started
	close(release)
	requests.Wait()
}

func TestFailedPluginCollectorDiscardsDocument(t *testing.T) {
	table := router.NewTable([]router.Record{{Name: "home", Pattern: "^/$"}})
	handlers, err := NewHandlers(Vite(strings.NewReader(template)), HandlerOptions{
		Match: table.Match,
		Plugins: []Plugin{{Name: "failure", Setup: func(ctx *PluginContext) (Services, error) {
			return nil, ctx.AfterRender("state", func() (any, error) { return nil, errors.New("private error details") })
		}}},
		Document: func(_ http.ResponseWriter, _ *http.Request, page *Page) {
			page.Render(func(out *ssr.Buffer) { out.WriteString("rendered page") })
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	response := httptest.NewRecorder()
	handlers.Document.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))

	if response.Code != http.StatusInternalServerError || response.Body.String() != "Internal Server Error\n" {
		t.Fatalf("published failed render: %d %s", response.Code, response.Body.String())
	}
}

func TestParallelPluginFailureCancelsPeersAndPreservesCause(t *testing.T) {
	for _, panics := range []bool{false, true} {
		t.Run(fmt.Sprintf("panic=%t", panics), func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				started := make(chan struct{})
				cause := errors.New("private setup failure")
				plan, err := planPlugins([]Plugin{
					{Name: "waiting", Filename: "1.go", Parallel: true, Setup: func(ctx *PluginContext) (Services, error) {
						close(started)
						select {
						case <-ctx.Done():
							return nil, ctx.Err()
						case <-time.After(time.Minute):
							t.Error("peer kept running after setup failed")
							return nil, nil
						}
					}},
					{Name: "failed", Filename: "2.go", Parallel: true, Setup: func(*PluginContext) (Services, error) {
						<-started
						if panics {
							panic(cause)
						}
						return nil, cause
					}},
				})
				if err != nil {
					t.Fatal(err)
				}
				ctx, cancel := context.WithCancelCause(t.Context())
				defer cancel(nil)
				_, _, err = plan.run(ctx, cancel, &pinia.Root{})
				if !errors.Is(err, cause) || !strings.Contains(err.Error(), `plugin "failed"`) {
					t.Fatalf("unexpected setup failure: %v", err)
				}
			})
		})
	}
}

func TestParallelProviderReleasesItsOwnDependents(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		unblock := make(chan struct{})
		var order []string
		record := func(name string) func(*PluginContext) (Services, error) {
			return func(*PluginContext) (Services, error) {
				order = append(order, name)
				return nil, nil
			}
		}
		plan, err := planPlugins([]Plugin{
			{Filename: "2-auth.go", Setup: record("auth")},
			{Filename: "10-theme.go", Setup: record("theme")},
			{Filename: "background.go", Parallel: true, Setup: func(*PluginContext) (Services, error) { <-unblock; return nil, nil }},
			{Filename: "profile.go", DependsOn: []string{"user"}, Setup: func(*PluginContext) (Services, error) { close(unblock); return nil, nil }},
			{Filename: "user.go", Parallel: true, Setup: func(*PluginContext) (Services, error) { return nil, nil }},
		})
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancelCause(t.Context())
		defer cancel(nil)
		if _, _, err := plan.run(ctx, cancel, &pinia.Root{}); err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(order, []string{"theme", "auth"}) {
			t.Fatalf("order = %v", order)
		}
	})
}
