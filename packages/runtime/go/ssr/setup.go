package ssr

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strconv"
	"strings"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

// Async components are evaluated in render order. Only explicitly parallel
// loaders may start goroutines. The buffer itself has a single owner.
type setupState struct {
	ctx     context.Context
	client  *data.Client
	err     error
	results map[string]any
	path    string
	next    int
}

// SetRequest returns the application context shared by route middleware and
// async setup. Set Route first and keep this buffer for the entire request.
func (b *Buffer) SetRequest(ctx context.Context, client *data.Client) context.Context {
	ctx = router.WithApp(ctx, &router.App{Pinia: &b.Pinia, Queries: b.QueryCache(), Client: client, Route: b.Route})
	b.request = &setupState{ctx: ctx, client: client}
	return ctx
}

func (b *Buffer) QueryCache() *colada.Cache {
	if b.queries == nil {
		b.queries = colada.NewRequestCache()
	}
	return b.queries
}

// UseQuery reads the request cache. Loader failures are query state; an
// expired request or an invalid shared key still stops rendering.
func UseQuery[T any](b *Buffer, options colada.Options[T]) colada.State[T] {
	var zero colada.State[T]
	if b.request == nil {
		b.request = &setupState{err: errors.New("useQuery requires SetRequest")}
	}
	s := b.request
	if s.err != nil {
		return zero
	}

	state, err := colada.Ensure(b.QueryCache(), options).Refresh(s.ctx, s.client)
	if s.err = s.ctx.Err(); s.err != nil {
		return zero
	}
	if state == nil {
		s.err = err
		return zero
	}
	return *state
}

// EnterSetup assigns each async parent its own child sequence. Browser
// siblings may finish awaiting in a different order than they were started.
func (b *Buffer) EnterSetup(component string) func() {
	s := b.request
	if s == nil || s.ctx == nil {
		b.request = &setupState{err: errors.New("async setup requires SetRequest")}
		return func() {}
	}

	path, next := s.path, s.next
	s.path = path + "/" + strconv.Itoa(next) + "@" + component
	s.next = 0
	return func() { s.path, s.next = path, next+1 }
}

// Capture isolates one component's descendants. Slot callbacks retain the
// original buffer pointer, so redirect all three outputs on that buffer.
// Only a failed setup triggers another render. Panics are never recovered.
func (b *Buffer) Capture(component string, render func(failed bool)) {
	if b.Err() != nil {
		return
	}

	if b.request == nil {
		// Static renders need no hydration state. An async child without
		// SetRequest remains a configuration error.
		render(false)
		return
	}
	defer b.EnterSetup(component)()

	s := b.request
	redirect, slots, targets, results := b.redirect, b.slotState, b.targets, s.results
	stores := b.Pinia
	queries := b.QueryCache().Fork()

	b.Pinia = stores.Fork()
	var staged strings.Builder
	b.redirect, b.targets, s.results = &staged, nil, nil
	b.markers = slices.Clone(b.markers)

	render(false)

	children, values := b.targets, s.results
	b.redirect, b.targets, s.results = redirect, targets, results
	if b.Err() != nil {
		b.slotState = slots
		b.Pinia = stores
		b.queries = queries
		router.AppFrom(s.ctx).Queries = queries
		if s.ctx.Err() != nil || errors.Is(s.err, context.Canceled) {
			return
		}

		// Replay only the fallback. No error details or values from the
		// discarded subtree may reach the hydration snapshot.
		s.err, s.next = nil, 0
		s.publish(s.path+":!failed", true)
		render(true)
		return
	}

	b.WriteString(staged.String())
	b.mergeTeleports(children)
	if s.results == nil {
		s.results = values
	} else {
		maps.Copy(s.results, values)
	}
}

func (b *Buffer) mergeTeleports(children map[string][]string) {
	if len(children) == 0 {
		return
	}
	if b.targets == nil {
		b.targets = children
		return
	}

	for target, parts := range children {
		b.targets[target] = append(b.targets[target], parts...)
	}
}

func (s *setupState) publish(key string, value any) {
	if s.results == nil {
		s.results = make(map[string]any)
	}
	s.results[key] = value
}

// Await publishes only successful public setup values. Callers must check
// Err before sending any bytes, including Teleport targets or setup data.
func Await[T any](b *Buffer, binding string, load func(context.Context, *data.Client) (T, error)) T {
	var zero T
	s := b.request
	if s.err != nil {
		return zero
	}
	if s.err = s.ctx.Err(); s.err != nil {
		return zero
	}

	value, err := load(s.ctx, s.client)
	if s.err = s.ctx.Err(); s.err != nil {
		return zero
	}
	if err != nil {
		s.err = err
		return zero
	}

	s.publish(s.path+":"+binding, value)
	return value
}

func (b *Buffer) Err() error {
	if b.request == nil {
		return nil
	}
	if b.request.ctx == nil && b.request.err == nil {
		return errors.New("missing request context")
	}
	if b.request.err != nil {
		return b.request.err
	}
	return b.request.ctx.Err()
}

func (b *Buffer) SetupData() map[string]any {
	if b.request == nil || b.Err() != nil {
		return nil
	}
	return b.request.results
}

// Fail stops this subtree before its render or setup data can be published.
func (b *Buffer) Fail(err error) {
	if b.request == nil {
		b.request = &setupState{err: err}
	} else if b.request.err == nil {
		b.request.err = err
	}
}
