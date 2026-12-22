package ssr

import (
	"context"
	"errors"
	"strconv"

	"vue-go-ssr/go/data"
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

// SetRequest supplies the request lifetime and transport to async setup.
func (b *Buffer) SetRequest(ctx context.Context, client *data.Client) {
	b.request = &setupState{ctx: ctx, client: client}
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
	if s.results == nil {
		s.results = make(map[string]any)
	}
	s.results[s.path+":"+binding] = value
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
