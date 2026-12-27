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

type flight struct {
	done   chan struct{}
	cancel context.CancelFunc
	state  queryState
	err    error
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

func (e Entry[T]) Seed(value T) {
	c := e.cache
	c.mu.Lock()
	defer c.mu.Unlock()
	e.publish(success(value), nil)
}

func (e Entry[T]) publish(state State[T], err error) {
	c := e.cache
	if c.entries == nil {
		c.entries = make(map[string]result)
	}
	c.entries[e.hash] = result{key: e.options.Key, state: state, when: c.clock(), err: err}
}

func (e Entry[T]) Get() (T, bool) {
	c := e.cache
	c.mu.Lock()
	defer c.mu.Unlock()
	state, ok := c.entries[e.hash].state.(State[T])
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
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	c := e.cache
	c.mu.Lock()
	cached := c.entries[e.hash]
	if cached.state != nil {
		if _, ok := cached.state.(State[T]); !ok {
			c.mu.Unlock()
			return nil, ErrKeyType
		}
	}

	if previous := c.pending[e.hash]; previous != nil {
		if !force {
			c.mu.Unlock()
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-previous.done:
				return read[T](previous.state, previous.err)
			}
		}
		previous.cancel()
	}

	if !force && cached.state != nil {
		fresh := cached.err == nil && c.clock().Sub(cached.when).Milliseconds() < e.options.StaleTimeMs
		if c.initial || fresh {
			c.mu.Unlock()
			return read[T](cached.state, cached.err)
		}
	}

	if c.pending == nil {
		c.pending = make(map[string]*flight)
	}
	child, cancel := context.WithCancel(ctx)
	defer cancel()
	pending := &flight{done: make(chan struct{}), cancel: cancel}
	c.pending[e.hash] = pending
	c.mu.Unlock()

	value, err := e.options.Query(child, client)

	c.mu.Lock()
	defer c.mu.Unlock()
	defer close(pending.done)
	if c.pending[e.hash] == pending {
		delete(c.pending, e.hash)
	}
	// A superseded loader may have ignored cancellation and returned success.
	if cancelled := child.Err(); cancelled != nil {
		pending.err = cancelled
		return nil, cancelled
	}

	state := success(value)
	if err != nil {
		// A failed refresh can still display the previous successful data.
		state, _ = c.entries[e.hash].state.(State[T])
		state.Status = "error"
		state.Error = &QueryError{Message: "Query failed"}
	}
	pending.state, pending.err = state, err
	e.publish(state, err)
	return &state, err
}

// Fork creates a savepoint at a sequential component boundary. Published
// values are immutable. In-flight work is never shared across boundaries.
func (c *Cache) Fork() *Cache {
	c.mu.Lock()
	defer c.mu.Unlock()
	return &Cache{entries: maps.Clone(c.entries), now: c.now, initial: c.initial}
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
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.clock()
	var items []Snapshot
	for _, hash := range slices.Sorted(maps.Keys(c.entries)) {
		entry := c.entries[hash]
		items = append(items, Snapshot{
			Key:   slices.Clone(entry.key),
			Data:  entry.state.data(),
			AgeMs: max(0, now.Sub(entry.when).Milliseconds()),
			Error: entry.err != nil,
		})
	}
	return items
}
