package ssr

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strconv"
	"strings"
	"sync"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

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

// QueryBatch mirrors Vue server prefetch. Setup sees the cache as it stands.
// Each component joins its independent reads before rendering the template.
type QueryBatch []func() error

func PrefetchQuery[T any](b *Buffer, batch *QueryBatch, options colada.Options[T]) *colada.State[T] {
	if b.request == nil || b.request.ctx == nil {
		b.Fail(errors.New("useQuery requires SetRequest"))
		return &colada.State[T]{}
	}
	ctx, client := b.renderContext(), b.request.client
	entry := colada.Ensure(b.QueryCache(), options)
	current := entry.Current()
	// The browser cache already holds the final result when setup runs again.
	// Only cold reads need a marker, scoped to this instance and call site.
	if current.Status == "pending" {
		b.request.publish(b.request.path+":?"+strconv.Itoa(len(*batch)), true)
	}
	*batch = append(*batch, func() error {
		state, err := entry.Refresh(ctx, client)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if state == nil {
			return err
		}
		current = *state
		return nil
	})
	return &current
}

func (batch QueryBatch) Resolve(b *Buffer) {
	if len(batch) == 1 {
		if err := batch[0](); err != nil {
			b.Fail(err)
		}
		return
	}
	var group sync.WaitGroup
	errs := make([]error, len(batch))
	for i, read := range batch {
		group.Go(func() {
			defer func() {
				if recover() != nil {
					errs[i] = errRenderPanicked
				}
			}()
			errs[i] = read()
		})
	}
	group.Wait()
	for _, err := range errs {
		if err != nil {
			b.Fail(err)
			return
		}
	}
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

	ctx := b.renderContext()
	state, err := colada.Ensure(b.QueryCache(), options).Refresh(ctx, s.client)
	if s.err = ctx.Err(); s.err != nil {
		return zero
	}
	if state == nil {
		s.err = err
		return zero
	}
	return *state
}

// EnterSetup assigns each query or async parent its own child sequence. Browser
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

type boundaryReporterKey struct{}

// WithBoundaryReporter receives the original error on the server. Only the
// sanitized fallback data is passed to the browser.
func WithBoundaryReporter(ctx context.Context, report func(context.Context, error)) context.Context {
	return context.WithValue(ctx, boundaryReporterKey{}, report)
}

type BoundarySlot struct {
	Error *apperror.Error
}

func (b *Buffer) ErrorBoundary(content func(*Buffer, string), fallback func(*Buffer, string, *BoundarySlot)) {
	if b.Err() != nil {
		return
	}
	if b.request == nil {
		b.Slot(content, "", nil)
		return
	}
	defer b.EnterSetup("ErrorBoundary")()

	s := b.request
	targets, results := b.targets, s.results
	headStart := len(b.head)
	stores := b.Pinia
	queries := b.QueryCache()
	queryScope := queries.Scope()
	originalCtx := s.ctx
	app := *router.AppFrom(originalCtx)
	app.Queries = queryScope
	s.ctx = router.WithApp(originalCtx, &app)
	b.queries = queryScope
	b.Pinia = stores.Fork()
	b.targets, s.results = nil, nil

	var staged strings.Builder
	slots := b.slotState
	slots.markers = slices.Clone(slots.markers)
	b.renderRegion(&staged, slots, func() {
		b.Slot(content, "", nil)
		slots = b.slotState
	})

	children, values := b.targets, s.results
	b.targets, s.results = targets, results
	b.queries, s.ctx = queries, originalCtx
	if err := b.Err(); err != nil {
		b.Pinia = stores
		b.head = b.head[:headStart]
		if b.renderContext().Err() != nil || errors.Is(err, context.Canceled) {
			return
		}

		s.err, s.next = nil, 0
		if report, _ := originalCtx.Value(boundaryReporterKey{}).(func(context.Context, error)); report != nil {
			report(originalCtx, err)
		}
		public := apperror.Public(err)
		s.publish(s.path+":!error", public)
		b.Slot(BindSlot(fallback, &BoundarySlot{Error: &public}), "", nil)
		return
	}

	queryScope.Commit()
	b.slotState = slots
	b.WriteString(staged.String())
	b.targets = append(b.targets, children...)
	if s.results == nil {
		s.results = values
	} else {
		maps.Copy(s.results, values)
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
	ctx := b.renderContext()
	if s.err = ctx.Err(); s.err != nil {
		return zero
	}

	value, err := load(ctx, s.client)
	if s.err = ctx.Err(); s.err != nil {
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

func LoaderResult[T any](out *Buffer, name string) colada.State[T] {
	return router.QueryState[T](out.renderContext(), name)
}
