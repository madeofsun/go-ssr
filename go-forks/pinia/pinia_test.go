package pinia_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/madeofsun/go-ssr/go-forks/pinia"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

type state struct {
	Count float64 `json:"count"`
}

type counter struct {
	state   *state
	doubled func() float64
}

func TestUse(t *testing.T) {
	var a, b pinia.Root
	factories, bindings, reads := 0, 0, 0
	use := func(root *pinia.Root) *counter {
		return pinia.Use(root, "counter", func() *state {
			factories++
			return &state{}
		}, func(s *state) *counter {
			bindings++
			return &counter{s, ssr.Computed(func() float64 {
				reads++
				return s.Count * 2
			})}
		})
	}

	pinia.Seed(&a, "counter", &state{Count: 7})
	pinia.Seed(&a, "unused", &state{Count: 1})

	first, second := use(&a), use(&a)
	if first != second || factories != 0 || bindings != 1 || reads != 0 {
		t.Fatal("expected a single seeded instance with a lazy getter")
	}
	if first.doubled() != 14 || second.doubled() != 14 || reads != 1 {
		t.Fatal("getter should be evaluated once per root")
	}

	other := use(&b)
	if other.state == first.state || other.doubled() != 0 || reads != 2 || factories != 1 {
		t.Fatal("state or getter cache leaked between roots")
	}

	raw, err := json.Marshal(a.State())
	if err != nil || string(raw) != `{"counter":{"count":7}}` {
		t.Fatalf("unexpected public state %s, %v", raw, err)
	}
}

func TestInitialize(t *testing.T) {
	var root pinia.Root
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	failed := errors.New("unavailable")
	load := func() (*state, error) { return &state{Count: 1}, failed }
	if got, err := pinia.Initialize(ctx, &root, "counter", load); got != nil || err != failed {
		t.Fatalf("failed load returned %v, %v", got, err)
	}
	if got, err := pinia.Initialize(ctx, &root, "counter", func() (*state, error) {
		return nil, nil
	}); got != nil || err != pinia.ErrRejected {
		t.Fatalf("empty result returned %v, %v", got, err)
	}

	if got, err := pinia.Initialize(ctx, &root, "counter", func() (*state, error) {
		cancel()
		return &state{Count: 2}, nil
	}); got != nil || err != context.Canceled {
		t.Fatalf("cancelled load returned %v, %v", got, err)
	}

	unexpected := func() (*state, error) {
		t.Fatal("initializer should have been skipped")
		return nil, nil
	}
	if _, err := pinia.Initialize(ctx, &root, "counter", unexpected); err != context.Canceled {
		t.Fatalf("expected cancellation before loading, got %v", err)
	}

	ctx = context.Background()
	got, err := pinia.Initialize(ctx, &root, "counter", func() (*state, error) {
		return &state{Count: 3}, nil
	})
	if err != nil || got == nil || got.Count != 3 || len(root.State()) != 0 {
		t.Fatalf("expected a successful retry and no hydration data before use, got %v, %v", got, err)
	}
	if _, err := pinia.Initialize(ctx, &root, "counter", unexpected); err != pinia.ErrStarted {
		t.Fatalf("duplicate initialization returned %v", err)
	}

	used := pinia.Use(&root, "counter", func() *state { return &state{} }, func(s *state) *state { return s })
	if used != got || root.State()["counter"] != got {
		t.Fatal("the successful result must be shared by rendering and hydration")
	}
	if _, err := pinia.Initialize(ctx, &root, "other", unexpected); err != pinia.ErrStarted {
		t.Fatalf("initialization after first use returned %v", err)
	}
}

func TestFailedCaptureDiscardsFirstUses(t *testing.T) {
	var out ssr.Buffer
	out.SetRequest(context.Background(), nil)
	use := func(id string) *state {
		return pinia.Use(&out.Pinia, id, func() *state { return &state{} }, func(s *state) *state { return s })
	}

	outer := use("outer")
	out.Capture("panel", func(failed bool) {
		if failed {
			use("fallback")
			return
		}
		use("discarded")
		ssr.Await(&out, "load", func(context.Context, *data.Client) (bool, error) {
			return false, errors.New("unavailable")
		})
	})

	out.Capture("success", func(bool) { use("live") })
	stores := out.Pinia.State()
	if out.Err() != nil || len(stores) != 3 || stores["outer"] != outer || stores["fallback"] == nil || stores["live"] == nil {
		t.Fatalf("expected only the surviving stores, got %v, %v", stores, out.Err())
	}
}
