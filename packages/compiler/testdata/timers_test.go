package example

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

var cleanups int

func observe(format func(float64) string, stage float64) string {
	if stage == 7 {
		cleanups++
	}
	if stage == 8 {
		time.Sleep(11 * time.Millisecond)
	}
	return format(stage)
}

func TestDirectLoaderChecksDeadlineAfterComputation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		for _, load := range []func(context.Context, *data.Client) (string, error){ComputeAtExit, ComputeBeforeThrow} {
			ctx, cancel := context.WithTimeout(t.Context(), 10*time.Millisecond)
			value, err := load(ctx, nil)
			cancel()
			if value != "" || err != context.DeadlineExceeded {
				t.Fatalf("published late outcome %q, %v", value, err)
			}
		}

		if value, err := ComputeAtExit(t.Context(), nil); value == "" || err != nil {
			t.Fatal("live parent", value, err)
		}
	})
}

func TestTimeoutIncludesCleanupButExcludesLaterSiblingWork(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		for _, load := range []func(context.Context, *data.Client) (bool, error){TimedFirst, TimedLast, LateCleanup} {
			if ok, err := load(t.Context(), nil); !ok || err != nil {
				t.Fatal(ok, err)
			}
		}
	})
}

func TestTimerScopes(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx := t.Context()
		if err := Delay(ctx, nil, 0.5); err == nil {
			t.Fatal("accepted fractional duration")
		}
		if err := TimedDelay(ctx, nil, 5); err != nil {
			t.Fatal(err)
		}

		start := time.Now()
		if err := TimedDelay(ctx, nil, 100); err != context.DeadlineExceeded || time.Since(start) != 20*time.Millisecond {
			t.Fatal("child swallowed deadline", err, time.Since(start))
		}

		start = time.Now()
		if err := GroupDeadline(ctx, nil); err != context.DeadlineExceeded || time.Since(start) != 10*time.Millisecond {
			t.Fatal("group deadline", err, time.Since(start))
		}
		if got, err := Partial(ctx, nil, 10); got != "main:fallback" || err != nil {
			t.Fatal(got, err)
		}
		if got, err := Partial(ctx, nil, 75); got != "main:extra" || err != nil {
			t.Fatal(got, err)
		}
	})
}

// Simulate the interval after the deadline but before the timer fires.
type expiredContext struct{ context.Context }

func (expiredContext) Deadline() (time.Time, bool) { return time.Now().Add(-time.Millisecond), true }

func TestTimedQuery(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		client, err := data.NewClient("https://example.test", time.Second)
		if err != nil {
			t.Fatal(err)
		}

		old := http.DefaultTransport
		defer func() { http.DefaultTransport = old }()

		cleanups = 0
		calls := 0
		failure := errors.New("original failure")
		http.DefaultTransport = transport(func(r *http.Request) (*http.Response, error) {
			calls++
			switch r.URL.Query().Get("key") {
			case "blocked":
				<-r.Context().Done()
				return nil, r.Context().Err()
			case "fail":
				return nil, failure
			}

			return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}},
				Body: io.NopCloser(strings.NewReader(`{"name":"ok"}`))}, nil
		})

		root := t.Context()
		if _, err := AfterComputation(root, client); err != context.DeadlineExceeded || calls != 0 {
			t.Fatal("late query after synchronous work", err, calls)
		}
		if _, err := FetchTimedRow(expiredContext{root}, client, TimerKey{}); err != context.DeadlineExceeded || calls != 0 {
			t.Fatal("late query before timer delivery", err, calls)
		}
		if got, err := Bounded(root, client, 0, "never"); err != nil || got != nil || calls != 0 {
			t.Fatal("zero deadline", got, err, calls)
		}
		if got, err := Bounded(root, client, 10, "blocked"); err != nil || got != nil || cleanups != 1 {
			t.Fatal("timeout recovery", got, err, cleanups)
		}
		if got, err := Bounded(root, client, 10, "ok"); err != nil || got.Name != "ok" {
			t.Fatal("parent reuse", got, err)
		}
		if _, err := Bounded(root, client, 10, "fail"); !errors.Is(err, failure) {
			t.Fatal("lost transport error", err)
		}

		ctx, cancel := context.WithCancel(root)
		time.AfterFunc(time.Millisecond, cancel)
		if _, err := Bounded(ctx, client, 10, "blocked"); !errors.Is(err, context.Canceled) || cleanups != 2 {
			t.Fatal("parent cancellation", err, cleanups)
		}
	})
}
