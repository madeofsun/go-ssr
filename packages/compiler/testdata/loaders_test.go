package example

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func jsonResponse(body string) *http.Response {
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": {"application/json"}},
		Body:       io.NopCloser(strings.NewReader(body)),
	}
}

func TestLoader(t *testing.T) {
	client, err := data.NewClient("https://example.test", time.Second)
	if err != nil {
		t.Fatal(err)
	}

	type requestKey struct{}
	ctx, cancel := context.WithCancel(context.WithValue(context.Background(), requestKey{}, "request"))
	defer cancel()

	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()

	var calls []string
	var backupFails bool
	failed := errors.New("stop")
	http.DefaultTransport = transport(func(r *http.Request) (*http.Response, error) {
		if r.Context().Value(requestKey{}) != "request" {
			t.Fatal("lost request context")
		}

		key := r.URL.Query().Get("key")
		calls = append(calls, key)
		if key == "fail" {
			return nil, failed
		}
		if key == "backup" && backupFails {
			return nil, errors.New("secondary error")
		}
		if key == "timeout" {
			return nil, context.DeadlineExceeded
		}
		if key == "aborted" {
			return nil, context.Canceled
		}
		if key == "cancel" {
			cancel()
		}

		body := `{"name":"` + key + `+"}`
		return jsonResponse(body), nil
	})

	if value, err := ResolveName(ctx, client, "a"); err != nil || value != "a+:a++" {
		t.Fatal(value, err)
	}
	if err := Warm(ctx, client); err != nil {
		t.Fatal(err)
	}
	if _, err := ResolveName(ctx, client, "fail"); !errors.Is(err, failed) {
		t.Fatal(err)
	}
	if got := strings.Join(calls, ","); got != "a,a+,warm,fail" {
		t.Fatal(got)
	}

	if got, err := Optional(ctx, client, "fail"); got != nil || err != nil {
		t.Fatal(got, err)
	}
	if got, err := Optional(ctx, client, "x"); err != nil || got.Name != "x+" {
		t.Fatal(got, err)
	}

	if got, err := Recover(ctx, client, "timeout"); err != nil || got != "late" {
		t.Fatal(got, err)
	}
	if got, err := Recover(ctx, client, "aborted"); err != nil || got != "aborted" {
		t.Fatal(got, err)
	}
	if _, err := Recover(ctx, client, "fail"); !errors.Is(err, failed) {
		t.Fatal(err)
	}

	if got, err := Retry(ctx, client, "fail"); err != nil || got != "backup+:backup++" {
		t.Fatal(got, err)
	}

	backupFails = true
	if _, err := Retry(ctx, client, "fail"); !errors.Is(err, failed) {
		t.Fatal(err)
	}

	calls = nil
	if got, err := Resume(ctx, client, "zero"); err != nil || got != 0 {
		t.Fatal(got, err)
	}
	if got, err := Resume(ctx, client, "fail"); err != nil || got != 42 {
		t.Fatal(got, err)
	}
	if err := RecoverVoid(ctx, client, "fail"); err != nil {
		t.Fatal(err)
	}
	if err := RecoverVoid(ctx, client, "ok"); err != nil {
		t.Fatal(err)
	}

	if got, err := Recover(ctx, client, "cancel"); got != "" || !errors.Is(err, context.Canceled) {
		t.Fatal(got, err)
	}
	if _, err := ResolveName(ctx, client, "never"); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if got := strings.Join(calls, ","); got != "zero,fail,resumed,fail,ok,warm,cancel" {
		t.Fatal(got)
	}
}

func TestCancellationOverridesTransportFailure(t *testing.T) {
	client, err := data.NewClient("https://example.test", time.Second)
	if err != nil {
		t.Fatal(err)
	}
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()

	http.DefaultTransport = transport(func(r *http.Request) (*http.Response, error) {
		cancel()
		return nil, errors.New("transport failed during cancellation")
	})

	if _, err := ResolveName(ctx, client, "cancel"); err != context.Canceled {
		t.Fatal("ordinary loader", err)
	}

	ctx, cancel = context.WithCancel(t.Context())
	defer cancel()
	trace = nil
	if err := CleanupVoid(ctx, client, "cancel"); err != context.Canceled || strings.Join(trace, ",") != "5" {
		t.Fatal("try/finally", err, trace)
	}
}

var trace []string

func observe(format func(float64) string, stage float64) string {
	trace = append(trace, fmt.Sprint(stage))
	return format(stage)
}

func TestCleanup(t *testing.T) {
	client, err := data.NewClient("https://example.test", time.Second)
	if err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()

	failed := errors.New("original")
	http.DefaultTransport = transport(func(r *http.Request) (*http.Response, error) {
		key := r.URL.Query().Get("key")
		trace = append(trace, key)

		switch key {
		case "fail":
			return nil, failed
		case "retry", "fallback":
			return nil, errors.New("temporary")
		case "cancel":
			cancel()
		}

		body := `{"value":"` + key + `"}`
		return jsonResponse(body), nil
	})

	for _, row := range []struct {
		key, result, want string
		err               error
	}{
		{"early", "early", "early,1,3", nil},
		{"ok", "next", "ok,1,next,3", nil},
		{"fallback", "1970-01-01T00:00:00.002Z", "fallback,1,2,3", nil},
		{"fail", "", "fail,1,3", failed},
		{"retry", "", "retry,1,fail,3", failed},
		{"cancel", "", "cancel,1,4", context.Canceled},
	} {
		trace = nil
		value, err := Nested(ctx, client, row.key)
		if value != row.result || !errors.Is(err, row.err) || strings.Join(trace, ",") != row.want {
			t.Errorf("%s returned %q with error %v and trace %v", row.key, value, err, trace)
		}
	}

	trace = nil
	for _, key := range []string{"early", "ok", "fail"} {
		err := CleanupVoid(context.Background(), client, key)
		if (key == "fail" && !errors.Is(err, failed)) || (key != "fail" && err != nil) {
			t.Fatal(key, err)
		}
	}
	if got := strings.Join(trace, ","); got != "5,ok,5,last,fail,5" {
		t.Fatal(got)
	}
}
