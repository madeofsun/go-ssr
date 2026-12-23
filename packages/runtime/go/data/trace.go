package data

import (
	"context"
	"slices"
	"sync"
	"time"
)

// Request records an upstream GET without its origin, query or response body.
// Status is zero if no HTTP response arrived.
type Request struct {
	Path       string
	Status     int
	Start, End time.Time
}

type traceKey struct{}

// Trace belongs to one incoming request. Parallel loaders share its context.
type Trace struct {
	mu       sync.Mutex
	requests []Request
}

func (t *Trace) WithContext(ctx context.Context) context.Context {
	return context.WithValue(ctx, traceKey{}, t)
}

func (t *Trace) record(r Request) {
	t.mu.Lock()
	t.requests = append(t.requests, r)
	t.mu.Unlock()
}

// Requests returns a snapshot in start order, regardless of completion order.
func (t *Trace) Requests() []Request {
	t.mu.Lock()
	requests := slices.Clone(t.requests)
	t.mu.Unlock()

	slices.SortFunc(requests, func(a, b Request) int { return a.Start.Compare(b.Start) })
	return requests
}
