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

func TestFailedBoundaryDiscardsFirstUses(t *testing.T) {
	var out ssr.Buffer
	out.SetRequest(context.Background(), nil)
	use := func(id string) *state {
		return pinia.Use(&out.Pinia, id, func() *state { return &state{} }, func(s *state) *state { return s })
	}

	outer := use("outer")
	out.ErrorBoundary(func(*ssr.Buffer, string) {
		use("discarded")
		ssr.Await(&out, "load", func(context.Context, *data.Client) (bool, error) {
			return false, errors.New("unavailable")
		})
	}, func(*ssr.Buffer, string, *ssr.BoundarySlot) {
		use("fallback")
	})

	out.ErrorBoundary(func(*ssr.Buffer, string) { use("live") }, nil)
	stores := out.Pinia.State()
	if out.Err() != nil || len(stores) != 3 || stores["outer"] != outer || stores["fallback"] == nil || stores["live"] == nil {
		t.Fatalf("expected only the surviving stores, got %v, %v", stores, out.Err())
	}
}
