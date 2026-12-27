package platform

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

func TestMountedNavigationReturnsRouteRedirectAsJSON(t *testing.T) {
	redirect := func(_ context.Context, _ *data.Client, to, _ *router.Location) (*router.Decision, error) {
		if to.Params["id"] != "a/b" || to.Query["view"] != "detail" {
			t.Fatalf("unexpected navigation target %+v", to)
		}
		return &router.Decision{Path: "/new/a%2Fb?view=detail"}, nil
	}
	table := router.NewTable([]router.Record{
		{Name: "old", Pattern: "^/old/([^/]+)$", Segments: []string{"old", ":id"}, Middleware: []router.Middleware{redirect}},
		{Name: "new", Pattern: "^/new/([^/]+)$", Segments: []string{"new", ":id"}},
	})
	handlers, err := NewHandlers(Vite(strings.NewReader(template)), HandlerOptions{
		Match: table.Match,
		Document: func(http.ResponseWriter, *http.Request, *Page) {
			t.Fatal("document rendered after a redirect")
		},
		NavigationData: func(*http.Request, *Page) (any, error) {
			t.Fatal("navigation data loaded after a redirect")
			return nil, nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	target := "/old/a%2Fb?view=detail"
	document := httptest.NewRecorder()
	handlers.Document.ServeHTTP(document, httptest.NewRequest(http.MethodGet, target, nil))
	if document.Code != http.StatusFound || document.Header().Get("Location") != "/new/a%2Fb?view=detail" {
		t.Fatalf("unexpected document redirect %d %v", document.Code, document.Header())
	}

	navigation := httptest.NewRecorder()
	http.StripPrefix("/navigation", handlers.Navigation).ServeHTTP(
		navigation, httptest.NewRequest(http.MethodGet, "/navigation"+target, nil),
	)
	if navigation.Code != http.StatusOK || navigation.Header().Get("Location") != "" ||
		navigation.Body.String() != `{"redirect":"/new/a%2Fb?view=detail"}` {
		t.Fatalf("unexpected navigation redirect %d %v %q", navigation.Code, navigation.Header(), navigation.Body)
	}
}

type traceOperation func(context.Context, string) (context.Context, func())

func (start traceOperation) Start(ctx context.Context, operation string) (context.Context, func()) {
	return start(ctx, operation)
}

func TestMountedNavigationTracesAndLogsWithoutRecordingQuery(t *testing.T) {
	type traceKey struct{}
	middleware := func(ctx context.Context, _ *data.Client, to, _ *router.Location) (*router.Decision, error) {
		if ctx.Value(traceKey{}) != "go-ssr.navigation" || to.Query["value"] != "fixture" {
			t.Fatal("middleware did not receive the trace context and route query")
		}
		return nil, nil
	}
	table := router.NewTable([]router.Record{
		{Name: "home", Pattern: "^/$", Middleware: []router.Middleware{middleware}},
	})
	var output bytes.Buffer
	ended := false
	handlers, err := NewHandlers(Vite(strings.NewReader(template)), HandlerOptions{
		Match: table.Match,
		Document: func(http.ResponseWriter, *http.Request, *Page) {
			t.Fatal("rendered a document for a navigation data request")
		},
		Logger: slog.New(slog.NewJSONHandler(&output, nil)),
		Tracer: traceOperation(func(ctx context.Context, operation string) (context.Context, func()) {
			return context.WithValue(ctx, traceKey{}, operation), func() { ended = true }
		}),
	})
	if err != nil {
		t.Fatal(err)
	}

	response := httptest.NewRecorder()
	handlers.Navigation.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/?value=fixture", nil))

	if response.Code != http.StatusOK || response.Body.String() != "{}" || !ended {
		t.Fatalf("unexpected navigation %d %q or unfinished trace", response.Code, response.Body)
	}
	log := output.String()
	if !strings.Contains(log, `"msg":"go-ssr.navigation"`) || !strings.Contains(log, `"path":"/"`) ||
		strings.Contains(log, "fixture") {
		t.Fatalf("unexpected access log %q", log)
	}
}
