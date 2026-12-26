package platform

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

func testPage(t *testing.T, ctx context.Context) (*Page, *httptest.ResponseRecorder) {
	t.Helper()
	shell, err := parseShell(template)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	page := &Page{shell: shell, w: w, r: httptest.NewRequestWithContext(ctx, "GET", "/", nil), Status: http.StatusOK}
	table := router.NewTable([]router.Record{{Name: "home", Pattern: "^/$"}})
	if !page.Match(table.Match) {
		t.Fatal("missing home route")
	}
	return page, w
}

func TestNavigationDeadlineUsesErrorHandler(t *testing.T) {
	ctx, cancel := context.WithDeadline(t.Context(), time.Now().Add(-time.Second))
	defer cancel()
	page, w := testPage(t, ctx)
	page.OnError = func(w http.ResponseWriter, err error) {
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("unexpected error %v", err)
		}
		w.WriteHeader(http.StatusServiceUnavailable)
	}

	if page.Navigate(nil) || w.Code != http.StatusServiceUnavailable {
		t.Fatalf("unexpected navigation response %d", w.Code)
	}
}

func TestRenderDeadlineDiscardsBufferedPage(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithTimeout(t.Context(), time.Second)
		defer cancel()
		page, w := testPage(t, ctx)
		if !page.Navigate(nil) {
			t.Fatal("navigation failed")
		}

		page.Render(func(out *ssr.Buffer) {
			out.WriteString("partial")
			<-ctx.Done()
		})

		body := w.Body.String()
		if w.Code != http.StatusGatewayTimeout || strings.Contains(body, "partial") || strings.Contains(body, "<script") {
			t.Fatalf("unexpected response %d %q", w.Code, body)
		}
	})
}

func TestClientCancellationSkipsErrorHandlerAndResponse(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	page, w := testPage(t, ctx)
	page.OnError = func(http.ResponseWriter, error) { t.Fatal("disconnected client") }

	cancel()
	if page.Navigate(nil) {
		t.Fatal("continued after cancellation")
	}
	page.Render(func(out *ssr.Buffer) { out.WriteString("partial") })

	if w.Body.Len() != 0 || len(w.Header()) != 0 {
		t.Fatal("published canceled response")
	}
}
