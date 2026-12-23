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
		ok         bool
	}{
		{"object", `{"label":"ok"}`, true},
		{"null", "null", false},
		{"bad type", `{"label":1}`, false},
		{"trailing data", "{}{}", false},
		{"too large", `{"label":"` + strings.Repeat("x", maxBody) + `"}`, false},
		{"redirect", "{}", false},
		{"error", "{}", false},
		{"wrong content type", "{}", false},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.Path != "/api/test" || r.URL.Query().Get("q") != "a & b" ||
					r.Header.Get("Accept") != "application/json" {
					t.Errorf("unexpected request %s %s", r.Method, r.URL)
				}
				if test.name != "wrong content type" {
					w.Header().Set("Content-Type", "application/json; charset=utf-8")
				}
				if test.name == "redirect" {
					http.Redirect(w, r, "/other", 302)
					return
				}
				if test.name == "error" {
					w.WriteHeader(503)
				}
				io.WriteString(w, test.body)
			}))
			defer server.Close()
			client, err := NewClient(server.URL, 3*time.Second)
			if err != nil {
				t.Fatal(err)
			}
			value, err := Get[result](context.Background(), client, "/api/test", url.Values{"q": {"a & b"}})
			if (err == nil) != test.ok || (test.ok && value.Label != "ok") || (!test.ok && value != nil) {
				t.Fatalf("result %v, error %v", value, err)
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
