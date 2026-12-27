// Package pinia holds the read-only side of Pinia for one native render.
// As in Vue setup, store access is synchronous. Parallel loaders return data
// to their caller and never receive the root.
package pinia

import "maps"

// Root's zero value is ready to use. Only the store definitions are compiled
// into the binary. State and lazy getter caches belong to the current render.
type Root struct {
	stores map[string]entry
}

type entry struct {
	state    any
	instance any
	used     bool
}

func (r *Root) put(id string, e entry) {
	if r.stores == nil {
		r.stores = make(map[string]entry)
	}
	r.stores[id] = e
}

// Seed installs a complete typed snapshot before the first use of a store.
func Seed[S any](r *Root, id string, state *S) {
	if state == nil || r.stores[id].state != nil {
		panic("pinia: missing, late or duplicate initial state for " + id)
	}
	r.put(id, entry{state: state})
}

// Use creates a store on first access, skipping the factory for a seeded store.
func Use[S, T any](r *Root, id string, initial func() *S, bind func(*S) *T) *T {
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
// bound stores are read-only and can share their computed values.
func (r *Root) Fork() Root {
	return Root{stores: maps.Clone(r.stores)}
}

// Merge records the stores used by a completed subtree. Seeded state and
// stores already used by the parent keep their existing instances.
func (r *Root) Merge(child Root) {
	for id, e := range child.stores {
		if e.used && !r.stores[id].used {
			r.put(id, e)
		}
	}
}
