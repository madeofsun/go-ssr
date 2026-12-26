package platform

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"testing"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

func TestAccessLogWithUpstream(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, "{}")
	}))
	defer server.Close()

	client, err := data.NewClient(server.URL, 3*time.Second)
	if err != nil {
		t.Fatal(err)
	}

	r := httptest.NewRequest("GET", "/reading?token=private", nil)
	access := accessLog{start: time.Now()}
	ctx := access.trace.WithContext(r.Context())
	if _, err := data.Get[struct{}](ctx, client, "/api/shelf", nil); err != nil {
		t.Fatal(err)
	}

	access.renderStart = time.Now()
	_, err = data.Get[struct{}](ctx, client, "/api/books", url.Values{"token": {"private"}})

	access.renderEnd = time.Now()
	if err != nil {
		t.Fatal(err)
	}

	summary := access.summary(r)

	calls := access.trace.Requests()
	if len(calls) != 2 {
		t.Fatalf("expected two data requests, got %d", len(calls))
	}

	shelf := calls[0].End.Sub(calls[0].Start)
	books := calls[1].End.Sub(calls[1].Start)
	pure := access.renderEnd.Sub(access.renderStart) - books
	total, err := time.ParseDuration(summary.Total)
	if err != nil {
		t.Fatal(err)
	}

	before := access.renderStart.Sub(access.start) - shelf
	after := total - access.renderEnd.Sub(access.start)
	if summary.Housekeeping != (before + after).String() {
		t.Errorf("housekeeping = %s, expected %s", summary.Housekeeping, before+after)
	}

	want := []upstreamLog{{"/api/shelf", 200, shelf.String()}, {"/api/books", 200, books.String()}}
	if summary.Path != "/reading" || summary.Method != "GET" || summary.Render != pure.String() ||
		summary.Network != (shelf+books).String() || !slices.Equal(summary.Requests, want) {
		t.Errorf("unexpected request summary: %+v", summary)
	}
}

func TestHousekeepingWithoutRender(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	access := accessLog{start: time.Now()}
	summary := access.summary(r)
	if summary.Render != "-" || summary.Housekeeping != summary.Total {
		t.Errorf("unexpected redirect timings: %+v", summary)
	}
}

func TestNetworkTime(t *testing.T) {
	at := func(ms int) time.Time { return time.UnixMilli(int64(ms)) }
	requests := []data.Request{
		{Start: at(1), End: at(4)},   // middleware
		{Start: at(6), End: at(12)},  // overlaps the start of rendering
		{Start: at(9), End: at(11)},  // nested
		{Start: at(10), End: at(15)}, // parallel
		{Start: at(18), End: at(21)}, // overlaps the end of rendering
	}

	if got := networkTime(requests, at(0), at(25)); got != 15*time.Millisecond {
		t.Errorf("whole request network time = %s", got)
	}
	if got := networkTime(requests, at(8), at(20)); got != 9*time.Millisecond {
		t.Errorf("render network time = %s", got)
	}
	if got := networkTime(requests, at(15), at(18)); got != 0 {
		t.Errorf("network time between calls = %s", got)
	}
}
