// Package colada implements the server side of Pinia Colada queries.
// A Cache belongs to one request. Only successful public data is hydrated.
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

type State[T any] struct{ Data T }

type Cache struct {
	mu      sync.Mutex
	entries map[string]result
	pending map[string]*flight
	now     func() time.Time
}

type queryState interface{ data() any }

type result struct {
	key   []string
	state queryState
	when  time.Time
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
	e.publish(State[T]{Data: value})
}

func (e Entry[T]) publish(state State[T]) {
	c := e.cache
	if c.entries == nil {
		c.entries = make(map[string]result)
	}
	c.entries[e.hash] = result{e.options.Key, state, c.clock()}
}

func (e Entry[T]) Get() (T, bool) {
	c := e.cache
	c.mu.Lock()
	defer c.mu.Unlock()
	state, ok := c.entries[e.hash].state.(State[T])
	return state.Data, ok
}

func (e Entry[T]) Refresh(ctx context.Context, client *data.Client) (*State[T], error) {
	return e.load(ctx, client, false)
}

func (e Entry[T]) Fetch(ctx context.Context, client *data.Client) (*State[T], error) {
	return e.load(ctx, client, true)
}

var ErrKeyType = errors.New("colada: query key reused for a different result type")

func read[T any](state queryState, err error) (*State[T], error) {
	if err != nil {
		return nil, err
	}
	value, ok := state.(State[T])
	if !ok {
		return nil, ErrKeyType
	}
	return &value, nil
}

func (e Entry[T]) load(ctx context.Context, client *data.Client, force bool) (*State[T], error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	c := e.cache
	c.mu.Lock()
	if cached, ok := c.entries[e.hash]; ok {
		if _, ok := cached.state.(State[T]); !ok {
			c.mu.Unlock()
			return nil, ErrKeyType
		}
		fresh := !cached.when.IsZero() && c.clock().Sub(cached.when).Milliseconds() < e.options.StaleTimeMs
		if !force && fresh {
			c.mu.Unlock()
			return read[T](cached.state, nil)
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
		err = cancelled
	}
	if err != nil {
		// Like Colada, keep the last data readable after an error, but
		// retry on refresh and omit the failed entry from hydration.
		if previous, ok := c.entries[e.hash]; ok && child.Err() == nil {
			previous.when = time.Time{}
			c.entries[e.hash] = previous
		}
		pending.err = err
		return nil, err
	}
	state := State[T]{Data: value}
	pending.state = state
	e.publish(state)
	return &state, nil
}

// Fork creates a savepoint at a sequential component boundary. Published
// values are immutable. In-flight work is never shared across boundaries.
func (c *Cache) Fork() *Cache {
	c.mu.Lock()
	defer c.mu.Unlock()
	return &Cache{entries: maps.Clone(c.entries), now: c.now}
}

type Snapshot struct {
	Key   []string `json:"key"`
	Data  any      `json:"data"`
	AgeMs int64    `json:"ageMs"`
}

func (s State[T]) data() any { return s.Data }

// Snapshot uses relative ages so browser and server clocks can differ.
// The JS adapter hashes the original keys with Colada's own toCacheKey.
func (c *Cache) Snapshot() []Snapshot {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.clock()
	var items []Snapshot
	for _, hash := range slices.Sorted(maps.Keys(c.entries)) {
		entry := c.entries[hash]
		if entry.when.IsZero() {
			continue
		}
		items = append(items, Snapshot{
			Key:   slices.Clone(entry.key),
			Data:  entry.state.data(),
			AgeMs: max(0, now.Sub(entry.when).Milliseconds()),
		})
	}
	return items
}
