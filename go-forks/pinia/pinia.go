// Package pinia holds the read-only side of Pinia for one native render.
// As in Vue setup, store access is synchronous. Parallel loaders return data
// to their caller and never receive the root.
package pinia

import (
	"context"
	"errors"
	"maps"
)

var (
	ErrRejected = errors.New("pinia: initializer rejected the loaded data")
	ErrStarted  = errors.New("pinia: initialization requires an unused store before rendering")
)

// Root's zero value is ready to use. Only the store definitions are compiled
// into the binary. State and lazy getter caches belong to the current render.
type Root struct {
	stores     map[string]entry
	rendering  bool
	navigating bool
}

type entry struct {
	state    any
	instance any
	seeded   bool
	used     bool
}

// BeginNavigation allows a guard to inspect defaults before deciding whether
// to initialize. It never reopens a root that has started rendering.
func (r *Root) BeginNavigation() func() {
	previous := r.navigating
	r.navigating = true
	return func() { r.navigating = previous }
}

func (r *Root) put(id string, e entry) {
	if r.stores == nil {
		r.stores = make(map[string]entry)
	}
	r.stores[id] = e
}

// Seed installs a complete typed snapshot before the first use of a store.
func Seed[S any](r *Root, id string, state *S) {
	if state == nil || r.rendering || r.stores[id].state != nil {
		panic("pinia: missing, late or duplicate initial state for " + id)
	}
	r.put(id, entry{state: state, seeded: true})
}

// Initialize stages state privately. A rejected or cancelled load leaves the
// root untouched. Callers must finish initialization before starting a render.
func Initialize[S any](ctx context.Context, r *Root, id string, load func() (*S, error)) (*S, error) {
	if r.rendering || r.stores[id].seeded {
		return nil, ErrStarted
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	state, err := load()
	if cancelled := ctx.Err(); cancelled != nil {
		return nil, cancelled
	}
	if err != nil {
		return nil, err
	}
	if state == nil {
		return nil, ErrRejected
	}
	if r.rendering || r.stores[id].seeded {
		return nil, ErrStarted
	}
	// Discard any computed getters bound to the defaults. The next guard
	// or component binds fresh getters to the published snapshot.
	r.put(id, entry{state: state, seeded: true, used: r.stores[id].used})
	return state, nil
}

// Use creates a store on first access, skipping the factory for a seeded store.
func Use[S, T any](r *Root, id string, initial func() *S, bind func(*S) *T) *T {
	if !r.navigating {
		r.rendering = true
	}

	e := r.stores[id]
	if e.instance != nil {
		return e.instance.(*T)
	}
	if e.state == nil {
		e.state = initial()
	}

	store := bind(e.state.(*S))
	e.instance = store
	e.used = true
	r.put(id, e)
	return store
}

// State returns the public Pinia root for hydration, excluding getters,
// actions and unused seeds. The caller serializes it after a successful render.
func (r *Root) State() map[string]any {
	state := make(map[string]any, len(r.stores))
	for id, e := range r.stores {
		if e.used {
			state[id] = e.state
		}
	}
	return state
}

// Fork isolates first uses inside a recoverable component boundary. Already
// initialized stores are read-only and can share their computed values.
func (r *Root) Fork() Root {
	return Root{stores: maps.Clone(r.stores), rendering: r.rendering, navigating: r.navigating}
}
