package platform

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

func TestNavigationLoadersShareReadsAndValidateSelection(t *testing.T) {
	var reads atomic.Int32
	var checks int
	lookup := colada.Options[string]{
		Key: []string{"product", "a/b"},
		Query: func(context.Context, *data.Client) (string, error) {
			reads.Add(1)
			return "product a/b", nil
		},
	}
	both := make(chan struct{})
	checkAccess := func(ctx context.Context, _ *data.Client, to, _ *router.Location) (*router.Decision, error) {
		checks++
		if to.Query["blocked"] == "yes" {
			return router.Allow(false), nil
		}
		colada.Ensure(router.AppFrom(ctx).Queries, colada.Options[string]{Key: []string{"middleware"}}).Seed("middleware")
		return nil, nil
	}
	parent := func(ctx context.Context, client *data.Client, to *router.LoaderLocation) error {
		if to.Name() != "product" {
			return errors.New("expected product route")
		}
		if _, err := colada.Ensure(router.AppFrom(ctx).Queries, lookup).Refresh(ctx, client); err != nil {
			return err
		}
		select {
		case <-both:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	product := func(ctx context.Context, client *data.Client, to *router.LoaderLocation) error {
		if id := to.Params().Get("id"); id == nil || *id != "a/b" {
			return errors.New("expected decoded product ID")
		}
		if to.Query().Get("currency") != nil {
			to.Query().GetDynamic("coupon")
		}
		_, err := colada.Ensure(router.AppFrom(ctx).Queries, lookup).Refresh(ctx, client)
		if err != nil {
			return err
		}
		if reads.Load() == 1 {
			close(both)
		}
		optional := colada.Options[string]{
			Key: []string{"optional"},
			Query: func(context.Context, *data.Client) (string, error) {
				return "", errors.New("private upstream failure")
			},
		}
		_, _ = colada.Ensure(router.AppFrom(ctx).Queries, optional).Refresh(ctx, client)
		return nil
	}
	table := router.NewTable([]router.Record{
		{Name: "shop", Pattern: "^/shop$", Segments: []string{"shop"}, Loader: parent},
		{Name: "product", Pattern: "^/shop/([^/]+)$", Segments: []string{"shop", ":id"}, Ancestors: []string{"shop"}, Middleware: []router.Middleware{checkAccess}, Loader: product},
		{Name: "other", Pattern: "^/other$", Segments: []string{"other"}, Loader: parent},
	})
	handlers, err := NewHandlers(Vite(strings.NewReader(template)), HandlerOptions{
		Match: table.Match,
		Document: func(_ http.ResponseWriter, _ *http.Request, page *Page) {
			page.Render(func(out *ssr.Buffer) {
				out.Text(ssr.UseQuery(out, lookup).Data)
			})
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	document := httptest.NewRecorder()
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	handlers.Document.ServeHTTP(document, httptest.NewRequestWithContext(ctx, http.MethodGet, "/shop/a%2Fb?tab=overview", nil))
	if document.Code != http.StatusOK || reads.Load() != 1 || !strings.Contains(document.Body.String(), `id="loader-state">[{"name":"shop","dependencies":{"name":true}},{"name":"product","dependencies":{"params":{"keys":["id"]},"query":{"keys":["currency"]}}}]`) {
		t.Fatalf("unexpected SSR %d with %d product reads: %s", document.Code, reads.Load(), document.Body)
	}

	request := func(target, selected string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodGet, target, nil)
		r.Header.Set("X-Go-SSR-Loaders", selected)
		out := httptest.NewRecorder()
		handlers.Navigation.ServeHTTP(out, r)
		return out
	}

	response := request("/shop/a%2Fb?currency=USD&coupon=x", `["product"]`)
	var payload navigationResponse
	if response.Code != http.StatusOK || json.Unmarshal(response.Body.Bytes(), &payload) != nil {
		t.Fatalf("navigation failed with %d: %s", response.Code, response.Body)
	}
	want := router.LoaderDependencies{
		Params: router.ValueDependencies{Keys: []string{"id"}},
		Query:  router.ValueDependencies{All: true},
	}
	if len(payload.Loaders) != 1 || !reflect.DeepEqual(payload.Loaders[0].Dependencies, want) || reads.Load() != 2 {
		t.Fatalf("unexpected loader dependencies or product reads: %+v, %d", payload.Loaders, reads.Load())
	}
	if len(payload.Queries) != 2 || !payload.Queries[0].Error || payload.Queries[1].Data != "product a/b" || strings.Contains(response.Body.String(), "private") {
		t.Fatalf("unexpected query data: %s", response.Body)
	}

	response = request("/shop/a%2Fb?blocked=yes", `["product"]`)
	if response.Code != http.StatusNotFound || reads.Load() != 2 || checks != 3 {
		t.Fatalf("parent access rule did not run: status %d, product reads %d, checks %d", response.Code, reads.Load(), checks)
	}
	for _, selection := range []string{`null`, `["other"]`, `["product","product"]`, `[]`, `invalid`} {
		if response := request("/shop/a%2Fb", selection); response.Code != http.StatusBadRequest {
			t.Errorf("selection %s returned %d", selection, response.Code)
		}
	}
}

func TestNavigationLoaderTimeoutDoesNotPublishSnapshots(t *testing.T) {
	loader := func(ctx context.Context, _ *data.Client, _ *router.LoaderLocation) error {
		colada.Ensure(router.AppFrom(ctx).Queries, colada.Options[string]{Key: []string{"query"}}).Seed("not published")
		return context.DeadlineExceeded
	}
	table := router.NewTable([]router.Record{{Name: "home", Pattern: "^/$", Loader: loader}})
	handlers, err := NewHandlers(Vite(strings.NewReader(template)), HandlerOptions{
		Match: table.Match,
		Document: func(http.ResponseWriter, *http.Request, *Page) {
			t.Fatal("rendered a document after a loader timeout")
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	for _, handler := range []http.Handler{handlers.Document, handlers.Navigation} {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.Header.Set("X-Go-SSR-Loaders", `["home"]`)
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, r)
		if out.Code != http.StatusGatewayTimeout || strings.Contains(out.Body.String(), "not published") {
			t.Fatalf("unexpected timeout response %d: %s", out.Code, out.Body)
		}
	}
}

func TestNavigationPublishesOnlyPublicFailureFields(t *testing.T) {
	for _, tt := range []struct {
		cause error
		want  apperror.Error
	}{
		{apperror.New(403, "Access denied"), apperror.New(403, "Access denied")},
		{ErrBlocked, apperror.New(404, "Not Found")},
		{context.DeadlineExceeded, apperror.New(504, "Gateway Timeout")},
		{errors.New("private upstream error"), apperror.New(500, "Internal Server Error")},
	} {
		table := router.NewTable([]router.Record{{Name: "home", Pattern: "^/$"}})
		handlers, err := NewHandlers(Vite(strings.NewReader(template)), HandlerOptions{
			Match: table.Match,
			Document: func(http.ResponseWriter, *http.Request, *Page) {
				t.Fatal("unexpected document request")
			},
			NavigationData: func(*http.Request, *Page) (any, error) {
				return "private data", tt.cause
			},
		})
		if err != nil {
			t.Fatal(err)
		}

		out := httptest.NewRecorder()
		handlers.Navigation.ServeHTTP(out, httptest.NewRequest(http.MethodGet, "/", nil))

		want, err := json.Marshal(map[string]apperror.Error{"error": tt.want})
		if err != nil {
			t.Fatal(err)
		}
		if out.Code != tt.want.StatusCode || out.Header().Get("Content-Type") != "application/json" || strings.TrimSpace(out.Body.String()) != string(want) {
			t.Errorf("failure %v returned %d %q", tt.cause, out.Code, out.Body)
		}
	}
}
