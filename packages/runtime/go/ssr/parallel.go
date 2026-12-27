package ssr

import (
	"context"
	"errors"
	"maps"
	"strings"
	"sync"

	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
)

type renderPart struct {
	before     string
	child      *Buffer
	panicValue any
}

type renderBatch struct {
	ctx         context.Context
	cancel      context.CancelCauseFunc
	work        sync.WaitGroup
	parts       []*renderPart
	targetStart int
	headStart   int
}

var errRenderPanicked = errors.New("render panicked")

func (b *Buffer) renderContext() context.Context {
	ctx := b.request.ctx
	if b.batch != nil {
		return router.WithApp(b.batch.ctx, router.AppFrom(ctx))
	}
	if b.activeBatch != nil {
		return router.WithApp(b.activeBatch, router.AppFrom(ctx))
	}
	return ctx
}

func (b *Buffer) renderRegion(output *strings.Builder, slots slotState, render func()) {
	previous, state, batch, active := b.redirect, b.slotState, b.batch, b.activeBatch
	b.redirect, b.slotState, b.batch = output, slots, nil
	if batch != nil {
		b.activeBatch = batch.ctx
	}
	defer func() {
		b.redirect, b.slotState, b.batch, b.activeBatch = previous, state, batch, active
	}()
	defer b.Finish()
	render()
}

// Schedule reserves one setup frame in visit order. The child renderer must
// enter its own frame before any descendant can allocate another one.
func (b *Buffer) Schedule(render func(*Buffer)) {
	if b.Err() != nil {
		return
	}
	if b.request == nil {
		render(b)
		return
	}
	if b.batch == nil {
		parent := b.request.ctx
		if b.activeBatch != nil {
			parent = b.activeBatch
		}
		ctx, cancel := context.WithCancelCause(parent)
		b.batch = &renderBatch{ctx: ctx, cancel: cancel, targetStart: len(b.targets), headStart: len(b.head)}
	}

	batch, state := b.batch, b.request
	child := &Buffer{
		Pinia:   b.Pinia.Fork(),
		Route:   b.Route,
		queries: b.QueryCache().Scope(),
		slotState: slotState{
			element: b.element,
		},
	}
	app := *router.AppFrom(state.ctx)
	app.Pinia = &child.Pinia
	app.Queries = child.queries
	child.request = &setupState{
		ctx:    router.WithApp(batch.ctx, &app),
		client: state.client,
		path:   state.path,
		next:   state.next,
	}
	state.next++

	output := b.output()
	part := &renderPart{before: output.String(), child: child}
	batch.parts = append(batch.parts, part)
	output.Reset()
	b.targets = append(b.targets, teleportPart{child: child})
	b.head = append(b.head, headPart{child: child})

	batch.work.Go(func() {
		defer func() {
			if failure := recover(); failure != nil {
				part.panicValue = failure
				batch.cancel(errRenderPanicked)
			}
		}()
		defer child.Finish()
		render(child)
		child.Finish()
		if err := child.Err(); err != nil {
			batch.cancel(err)
		}
	})
}

// Finish waits for all work in the current output region, then publishes
// successful results in visit order. Cancelled work must finish cleanup
// before an error can reach a boundary or the response writer.
func (b *Buffer) Finish() {
	failure := recover()
	if failure != nil {
		defer panic(failure)
	}
	batch := b.batch
	if batch == nil {
		return
	}
	b.batch = nil
	if failure != nil {
		batch.cancel(errRenderPanicked)
	}
	if err := b.Err(); err != nil {
		batch.cancel(err)
	}
	batch.work.Wait()
	defer batch.cancel(nil)
	for _, part := range batch.parts {
		if part.panicValue != nil {
			panic(part.panicValue)
		}
	}
	if err := context.Cause(batch.ctx); err != nil {
		b.targets = b.targets[:batch.targetStart]
		b.head = b.head[:batch.headStart]
		b.request.err = err
		return
	}

	output := b.output()
	after := output.String()
	output.Reset()
	for _, part := range batch.parts {
		output.WriteString(part.before)
		output.WriteString(part.child.String())
		b.Pinia.Merge(part.child.Pinia)
		part.child.queries.Commit()
		if values := part.child.request.results; len(values) > 0 {
			if b.request.results == nil {
				b.request.results = values
			} else {
				maps.Copy(b.request.results, values)
			}
		}
	}
	output.WriteString(after)
}
