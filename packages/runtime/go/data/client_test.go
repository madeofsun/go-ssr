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

func TestOutboundQueriesOnlySendDeclaredData(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for _, key := range []string{"Cookie", "Authorization", "Sec-Fetch-Site", "Sec-Fetch-Mode", "Sec-Fetch-Dest", "Sec-Fetch-User"} {
			if r.Header.Get(key) != "" {
				t.Errorf("forwarded incoming %s header", key)
			}
		}

		if r.URL.Path != "/api/lookup" || r.Header.Get("Accept") != "application/json" {
			t.Errorf("unexpected outbound request %s %s", r.Method, r.URL)
		}

		switch r.Method {
		case http.MethodGet:
			if r.URL.RawQuery != "label=a+b" || r.ContentLength != 0 {
				t.Errorf("unexpected GET request %s", r.URL)
			}
		case http.MethodPost:
			body, err := io.ReadAll(r.Body)
			if err != nil || string(body) != `{"label":"a b"}` || r.URL.RawQuery != "" ||
				r.Header.Get("Content-Type") != "application/json" {
				t.Errorf("unexpected POST request %s: %s (%v)", r.URL, body, err)
			}
		default:
			t.Errorf("unexpected method %s", r.Method)
		}

		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"label":"ok"}`)
	}))
	defer upstream.Close()

	client, err := NewClient(upstream.URL, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	incoming := httptest.NewRequest(http.MethodGet, "/dashboard?private=1", nil)
	incoming.AddCookie(&http.Cookie{Name: "session", Value: "private"})
	incoming.Header.Set("Authorization", "Bearer private")
	incoming.Header.Set("Sec-Fetch-Site", "cross-site")
	incoming.Header.Set("Sec-Fetch-Mode", "navigate")
	incoming.Header.Set("Sec-Fetch-Dest", "document")
	incoming.Header.Set("Sec-Fetch-User", "?1")

	host := http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		get, err := Get[result](r.Context(), client, "/api/lookup", url.Values{"label": {"a b"}})
		if err != nil || get.Label != "ok" {
			t.Fatalf("GET response: %v, %v", get, err)
		}

		post, err := Post[result](r.Context(), client, "/api/lookup", result{Label: "a b"})
		if err != nil || post.Label != "ok" {
			t.Fatalf("POST response: %v, %v", post, err)
		}
	})
	host.ServeHTTP(httptest.NewRecorder(), incoming)
}

func TestResultHookRunsOnlyAfterDecodingOnItsOwnClient(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/invalid" {
			io.WriteString(w, "null")
			return
		}
		io.WriteString(w, `{"label":"base"}`)
	}))
	defer upstream.Close()

	base, err := NewClient(upstream.URL, time.Second)
	if err != nil {
		t.Fatal(err)
	}

	type ownerKey struct{}
	ctx := context.WithValue(t.Context(), ownerKey{}, "alice")
	denied := errors.New("missing owner")
	private := base.WithResultHook(func(ctx context.Context, path string, value any) error {
		if path != "/portfolio" {
			t.Fatalf("unexpected result hook for %s", path)
		}
		owner, ok := ctx.Value(ownerKey{}).(string)
		if !ok {
			return denied
		}
		record := value.(*result)
		record.Label += " " + owner
		return nil
	})

	value, err := Get[result](ctx, private, "/portfolio", nil)
	if err != nil || value.Label != "base alice" {
		t.Fatalf("private result %v, error %v", value, err)
	}

	value, err = Get[result](ctx, base, "/portfolio", nil)
	if err != nil || value.Label != "base" {
		t.Fatalf("base result %v, error %v", value, err)
	}

	value, err = Get[result](t.Context(), private, "/portfolio", nil)
	if !errors.Is(err, denied) || value != nil {
		t.Fatalf("unowned result %v, error %v", value, err)
	}

	value, err = Get[result](ctx, private, "/invalid", nil)
	if err == nil || value != nil {
		t.Fatalf("invalid result %v, error %v", value, err)
	}
}
