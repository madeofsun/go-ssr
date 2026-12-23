package example

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

var cleaned atomic.Int32

func TestSharedSnapshot(t *testing.T) {
	rows := []Row{{Name: "one"}, {Name: "keep"}}
	input := &Snapshot{Main: &rows[0], Rows: rows[:1]}
	var calls sync.WaitGroup

	for range 16 {
		calls.Go(func() {
			got, err := Copies(t.Context(), nil, input)
			if err != nil || got.Primary == input.Main || got.Primary.Name != "one!" || got.Label != "one:2" {
				t.Errorf("copy returned %v, %v", got, err)
			}
		})
	}

	calls.Wait()
	if rows[0].Name != "one" || rows[1].Name != "keep" {
		t.Fatal("snapshot or spare slice capacity modified", rows)
	}
}

func observe(format func(float64) string, stage float64) string {
	if stage == 6 {
		cleaned.Add(1)
	}
	return format(stage)
}

func TestParallel(t *testing.T) {
	cleaned.Store(0)
	client, err := data.NewClient("https://example.test", 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}

	failure := errors.New("label failed")
	first := make(chan struct{})

	second := make(chan struct{})
	blocked := make(chan struct{})

	started := make(chan struct{}, 2)
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()

	http.DefaultTransport = transport(func(r *http.Request) (*http.Response, error) {
		key := r.URL.Query().Get("key")
		var wait <-chan struct{}

		switch key {
		case "reverse":
			close(first)
			wait = second
		case "reverse-label":
			wait = first
		case "slow":
			close(blocked)
			<-r.Context().Done()
			return nil, r.Context().Err()
		case "slow-label":
			wait = blocked
		case "cancel", "cancel-label":
			started <- struct{}{}
			<-r.Context().Done()
			return nil, r.Context().Err()
		case "missing-extra", "fail-label":
			return nil, failure
		}

		if wait != nil {
			select {
			case <-wait:
			case <-r.Context().Done():
				return nil, r.Context().Err()
			}
		}

		if key == "slow-label" {
			return nil, failure
		}
		if key == "reverse-label" {
			close(second)
		}

		body := `{"name":"` + key + `"}`
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}},
			Body: io.NopCloser(strings.NewReader(body))}, nil
	})

	root := t.Context()
	ctx, cancel := context.WithCancel(root)
	defer cancel()

	done := make(chan error, 1)
	go func() {
		_, err := PairFor(ctx, client, "cancel")
		done <- err
	}()
	<-started
	<-started
	pair, err := PairFor(root, client, "reverse")
	if err != nil || pair.Primary.Name != "reverse" || pair.Label != "reverse-label" {
		t.Fatalf("unexpected pair %v, error %v", pair, err)
	}

	cancel()
	if err := <-done; !errors.Is(err, context.Canceled) || cleaned.Load() != 1 {
		t.Fatalf("parent cancellation: %v, cleanups %d", err, cleaned.Load())
	}
	if pair, err := PairFor(root, client, "slow"); pair != nil || !errors.Is(err, failure) || cleaned.Load() != 2 {
		t.Fatalf("sibling failure: %v, %v, cleanups %d", pair, err, cleaned.Load())
	}
	if got, err := WithFallback(root, client, "missing"); err != nil || got != "missing:fallback" {
		t.Fatal(got, err)
	}
	if got, err := WithFallback(root, client, "present"); err != nil || got != "present:present-extra" {
		t.Fatal(got, err)
	}
	if got, err := AfterFailure(root, client, "fail"); err != nil || got != "backup" {
		t.Fatal(got, err)
	}
	if got, err := AfterFailure(root, client, "present"); err != nil || got != "ok" {
		t.Fatal(got, err)
	}
}
