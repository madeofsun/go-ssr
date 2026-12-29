// Package colada implements the server side of Pinia Colada queries.
// A request cache shares settled reads across middleware and rendering.
package colada

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

type Options[T any] struct {
	Key         []string
	StaleTimeMs int64
	Query       func(context.Context, *data.Client) (T, error)
}

type State[T any] struct {
	Data    T
	Status  string
	Error   *QueryError
	HasData bool
}

type QueryError struct{ Message string }

func (s State[T]) OptionalData() *T {
	if !s.HasData {
		return nil
	}
	return &s.Data
}

func success[T any](value T) State[T] {
	return State[T]{Data: value, Status: "success", HasData: true}
}

type Cache struct {
	parent  *Cache
	visible map[string]result

	mu      sync.Mutex
	entries map[string]result
	pending map[string]*flight
	now     func() time.Time
	initial bool
}

func NewRequestCache() *Cache {
	return &Cache{initial: true}
}

type queryState interface{ data() any }

type result struct {
	key   []string
	state queryState
	when  time.Time
	err   error
}

var ErrRecursiveQuery = errors.New("colada: a nested query cannot await its own cache entry")

type flight struct {
	done      chan struct{}
	cancel    context.CancelFunc
	result    result
	abandoned bool
}

type Entry[T any] struct {
	cache   *Cache
	options Options[T]
	hash    string
}

func (c *Cache) clock() time.Time {
	if c.now != nil {
		return c.now()
	}
	return time.Now()
}

func Ensure[T any](c *Cache, options Options[T]) Entry[T] {
	options.Key = slices.Clone(options.Key)
	hash, _ := json.Marshal(options.Key)
	return Entry[T]{c, options, string(hash)}
}

func (c *Cache) storage() *Cache {
	for c.parent != nil {
		c = c.parent
	}
	return c
}

// Scope shares cached and pending reads while staging the hydration snapshot.
func (c *Cache) Scope() *Cache { return &Cache{parent: c} }

// Commit adds this scope's reads to its parent's hydration snapshot.
func (c *Cache) Commit() {
	parent := c.parent
	storage := c.storage()
	storage.mu.Lock()
	defer storage.mu.Unlock()

	if parent.visible == nil {
		parent.visible = c.visible
	} else {
		maps.Copy(parent.visible, c.visible)
	}
	c.visible = nil
}

// remember runs under the shared cache lock, including for a scoped read.
func (e Entry[T]) remember(entry result) {
	if e.cache.visible == nil {
		e.cache.visible = make(map[string]result)
	}
	e.cache.visible[e.hash] = entry
}

func (e Entry[T]) Seed(value T) {
	c := e.cache.storage()
	c.mu.Lock()
	defer c.mu.Unlock()
	e.publish(c, success(value), nil)
}

func (e Entry[T]) publish(c *Cache, state State[T], err error) result {
	if c.entries == nil {
		c.entries = make(map[string]result)
	}
	entry := result{key: e.options.Key, state: state, when: c.clock(), err: err}
	c.entries[e.hash] = entry
	e.remember(entry)
	return entry
}

// Current reads the settled value without starting or waiting for a fetch.
func (e Entry[T]) Current() State[T] {
	c := e.cache.storage()
	c.mu.Lock()
	defer c.mu.Unlock()
	state, ok := c.entries[e.hash].state.(State[T])
	if !ok {
		return State[T]{Status: "pending"}
	}
	return state
}

func (e Entry[T]) Get() (T, bool) {
	c := e.cache.storage()
	c.mu.Lock()
	defer c.mu.Unlock()
	entry := c.entries[e.hash]
	state, ok := entry.state.(State[T])
	if ok {
		e.remember(entry)
	}
	return state.Data, ok && state.HasData
}

func (e Entry[T]) Refresh(ctx context.Context, client *data.Client) (*State[T], error) {
	return e.load(ctx, client, false)
}

func (e Entry[T]) Fetch(ctx context.Context, client *data.Client) (*State[T], error) {
	return e.load(ctx, client, true)
}

var ErrKeyType = errors.New("colada: query key reused for a different result type")

func read[T any](state queryState, err error) (*State[T], error) {
	if state == nil {
		return nil, err
	}
	value, ok := state.(State[T])
	if !ok {
		return nil, ErrKeyType
	}
	return &value, err
}

func (e Entry[T]) load(ctx context.Context, client *data.Client, force bool) (*State[T], error) {
	c := e.cache.storage()
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		c.mu.Lock()
		cached := c.entries[e.hash]
		if cached.state != nil {
			if _, ok := cached.state.(State[T]); !ok {
				c.mu.Unlock()
				return nil, ErrKeyType
			}
		}

		if previous := c.pending[e.hash]; previous != nil {
			// A nested loader shares its parent's request cache. Waiting for an
			// ancestor here would block the very query that needs to complete.
			if ctx.Value(previous) != nil {
				c.mu.Unlock()
				return nil, ErrRecursiveQuery
			}
			if !force {
				c.mu.Unlock()
				select {
				case <-ctx.Done():
					return nil, ctx.Err()
				case <-previous.done:
					if previous.abandoned {
						// The loading subtree was cancelled. A live borrower can still read this key.
						continue
					}
					state, err := read[T](previous.result.state, previous.result.err)
					if state != nil && ctx.Err() == nil {
						c.mu.Lock()
						e.remember(previous.result)
						c.mu.Unlock()
					}
					return state, err
				}
			}
			previous.cancel()
		}

		if !force && cached.state != nil {
			fresh := cached.err == nil && c.clock().Sub(cached.when).Milliseconds() < e.options.StaleTimeMs
			if c.initial || fresh {
				e.remember(cached)
				c.mu.Unlock()
				return read[T](cached.state, cached.err)
			}
		}

		if c.pending == nil {
			c.pending = make(map[string]*flight)
		}
		child, cancel := context.WithCancel(ctx)
		pending := &flight{done: make(chan struct{}), cancel: cancel, abandoned: true}
		c.pending[e.hash] = pending
		c.mu.Unlock()

		defer cancel()
		return e.resolve(ctx, child, client, c, pending)
	}
}

func (e Entry[T]) resolve(parent, ctx context.Context, client *data.Client, c *Cache, pending *flight) (*State[T], error) {
	defer func() {
		c.mu.Lock()
		defer c.mu.Unlock()
		if c.pending[e.hash] == pending {
			delete(c.pending, e.hash)
		}
		close(pending.done)
	}()
	value, err := e.options.Query(context.WithValue(ctx, pending, true), client)

	c.mu.Lock()
	defer c.mu.Unlock()
	// A superseded or cancelled loader may have ignored cancellation and returned success.
	if cancelled := ctx.Err(); cancelled != nil {
		pending.result.err = cancelled
		pending.abandoned = parent.Err() != nil
		return nil, cancelled
	}

	state := success(value)
	if err != nil {
		// A failed refresh can still display the previous successful data.
		state, _ = c.entries[e.hash].state.(State[T])
		state.Status = "error"
		state.Error = &QueryError{Message: "Query failed"}
	}
	pending.result = e.publish(c, state, err)
	pending.abandoned = false
	return &state, err
}

type Snapshot struct {
	Key   []string `json:"key"`
	Data  any      `json:"data,omitempty"`
	AgeMs int64    `json:"ageMs"`
	Error bool     `json:"error,omitempty"`
}

func (s State[T]) data() any {
	if !s.HasData {
		return nil
	}
	return s.Data
}

// Snapshot uses relative ages so browser and server clocks can differ.
// The JS adapter hashes the original keys with Colada's own toCacheKey.
func (c *Cache) Snapshot() []Snapshot {
	storage := c.storage()
	storage.mu.Lock()
	defer storage.mu.Unlock()
	now := storage.clock()
	var items []Snapshot
	for _, hash := range slices.Sorted(maps.Keys(c.visible)) {
		entry := c.visible[hash]
		items = append(items, Snapshot{
			Key:   slices.Clone(entry.key),
			Data:  entry.state.data(),
			AgeMs: max(0, now.Sub(entry.when).Milliseconds()),
			Error: entry.err != nil,
		})
	}
	return items
}
