package data

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"
)

type result struct {
	Label string `json:"label"`
}

func TestJSON(t *testing.T) {
	for _, test := range []struct {
		name, body string
		status     int
		plainText  bool
		ok         bool
	}{
		{name: "object", body: `{"label":"ok"}`, ok: true},
		{name: "null", body: "null"},
		{name: "bad type", body: `{"label":1}`},
		{name: "trailing data", body: "{}{}"},
		{name: "too large", body: `{"label":"` + strings.Repeat("x", maxBodyBytes) + `"}`},
		{name: "created", status: http.StatusCreated, body: `{"label":"ok"}`},
		{name: "redirect", status: http.StatusFound},
		{name: "error", body: "{}", status: http.StatusServiceUnavailable},
		{name: "wrong content type", body: "{}", plainText: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.Path != "/api/test" || r.URL.Query().Get("q") != "a & b" ||
					r.Header.Get("Accept") != "application/json" {
					t.Errorf("unexpected request %s %s", r.Method, r.URL)
				}

				if !test.plainText {
					w.Header().Set("Content-Type", "application/json; charset=utf-8")
				}
				if test.status == http.StatusFound {
					http.Redirect(w, r, "/other", http.StatusFound)
					return
				}
				if test.status != 0 {
					w.WriteHeader(test.status)
				}

				io.WriteString(w, test.body)
			}))
			defer server.Close()

			client, err := NewClient(server.URL, 3*time.Second)
			if err != nil {
				t.Fatal(err)
			}

			value, err := Get[result](context.Background(), client, "/api/test", url.Values{"q": {"a & b"}})

			if !test.ok {
				if err == nil || value != nil {
					t.Fatalf("expected an error and no result, got %v, %v", value, err)
				}
				return
			}
			if err != nil || value == nil || value.Label != "ok" {
				t.Fatalf("expected label ok, got %v, %v", value, err)
			}
		})
	}
}

func TestCancellation(t *testing.T) {
	started := make(chan struct{})
	stopped := make(chan struct{})

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		select {
		case <-r.Context().Done():
			close(stopped)
		case <-time.After(5 * time.Second):
		}
	}))
	defer server.Close()

	client, err := NewClient(server.URL, 4*time.Second)
	if err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	done := make(chan error, 1)
	go func() {
		_, err := Get[result](ctx, client, "/api/test", nil)
		done <- err
	}()

	select {
	case <-started:
		cancel()
	case <-time.After(2 * time.Second):
		t.Fatal("request did not start")
	}
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("cancel returned %v", err)
	}

	select {
	case <-stopped:
	case <-time.After(time.Second):
		t.Fatal("upstream request was not canceled")
	}
}

func TestTraceParallelQueries(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/failed" {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"label":"ok"}`)
	}))
	defer server.Close()

	client, err := NewClient(server.URL, 3*time.Second)
	if err != nil {
		t.Fatal(err)
	}

	var trace Trace
	ctx := trace.WithContext(t.Context())
	var group sync.WaitGroup

	for _, path := range []string{"/ok", "/failed"} {
		group.Go(func() {
			_, err := Get[result](ctx, client, path, url.Values{"secret": {"private"}})
			if (err != nil) != (path == "/failed") {
				t.Errorf("GET %s: %v", path, err)
			}
		})
	}

	group.Wait()

	// Reusing the client without this context must not extend the trace.
	if _, err := Get[result](t.Context(), client, "/other", nil); err != nil {
		t.Fatal(err)
	}

	calls := trace.Requests()
	if len(calls) != 2 || calls[1].Start.Before(calls[0].Start) {
		t.Fatalf("unexpected calls: %+v", calls)
	}

	status := map[string]int{}
	for _, call := range calls {
		if !call.End.After(call.Start) {
			t.Fatalf("invalid interval: %+v", call)
		}
		status[call.Path] = call.Status
	}
	if status["/ok"] != 200 || status["/failed"] != 503 {
		t.Errorf("unexpected paths or statuses: %v", status)
	}
}
