package colada

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

func TestFreshnessAndRequestIsolation(t *testing.T) {
	now := time.Unix(100, 0)
	cache := &Cache{now: func() time.Time { return now }}
	calls := 0
	options := Options[bool]{Key: []string{"a,b", "c"}, StaleTimeMs: 50, Query: func(context.Context, *data.Client) (bool, error) {
		calls++
		return false, nil
	}}
	entry := Ensure(cache, options)
	for _, delay := range []time.Duration{0, 49 * time.Millisecond} {
		now = now.Add(delay)
		result, err := entry.Refresh(t.Context(), nil)
		if err != nil || result.Data || calls != 1 {
			t.Fatal(result, err, calls)
		}
	}
	if items := cache.Snapshot(); len(items) != 1 || items[0].AgeMs != 49 || items[0].Data != false {
		t.Fatal(items)
	}
	now = now.Add(time.Millisecond)
	if _, err := entry.Refresh(t.Context(), nil); err != nil || calls != 2 {
		t.Fatal(err, calls)
	}
	if _, err := entry.Fetch(t.Context(), nil); err != nil || calls != 3 {
		t.Fatal(err, calls)
	}
	if _, ok := Ensure(&Cache{}, options).Get(); ok {
		t.Fatal("shared between requests")
	}
	if _, ok := Ensure(cache, Options[bool]{Key: []string{"a", "b,c"}}).Get(); ok {
		t.Fatal("ambiguous key")
	}
	if _, err := Ensure(cache, Options[int]{Key: options.Key}).Refresh(t.Context(), nil); !errors.Is(err, ErrKeyType) {
		t.Fatal(err)
	}
}

func TestRefreshJoinsPendingWorkAndFetchSupersedesIt(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var calls atomic.Int32
		entry := Ensure(&Cache{}, Options[int]{Key: []string{"shared"}, Query: func(ctx context.Context, _ *data.Client) (int, error) {
			if calls.Add(1) == 1 {
				<-ctx.Done()
				return 1, nil
			}
			return 2, nil
		}})
		errorsSeen := make(chan error, 2)
		for range 2 {
			go func() { _, err := entry.Refresh(t.Context(), nil); errorsSeen <- err }()
			synctest.Wait()
		}
		if calls.Load() != 1 {
			t.Fatal("duplicate refresh")
		}
		state, err := entry.Fetch(t.Context(), nil)
		if err != nil || state.Data != 2 {
			t.Fatal(state, err)
		}
		for range 2 {
			if err := <-errorsSeen; !errors.Is(err, context.Canceled) {
				t.Fatal(err)
			}
		}
		if value, ok := entry.Get(); !ok || value != 2 {
			t.Fatal(value, ok)
		}
	})
}

func TestRetryAfterFailureAndCancellation(t *testing.T) {
	var cache Cache
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	calls := 0
	entry := Ensure(&cache, Options[*string]{Key: []string{"nullable"}, StaleTimeMs: 1000, Query: func(context.Context, *data.Client) (*string, error) {
		calls++
		if calls == 1 {
			return nil, errors.New("private")
		}
		if calls == 2 {
			cancel()
		}
		return nil, nil
	}})
	for range 2 {
		if _, err := entry.Refresh(ctx, nil); err == nil {
			t.Fatal("expected an error")
		}
		if items := cache.Snapshot(); len(items) != 1 || !items[0].Error || items[0].Data != nil {
			t.Fatal(items)
		}
	}
	if _, err := entry.Refresh(t.Context(), nil); err != nil {
		t.Fatal(err)
	}
	if value, ok := entry.Get(); !ok || value != nil {
		t.Fatal(value, ok)
	}
}
func TestFailedForcedFetchKeepsPreviousDataButRequiresRefresh(t *testing.T) {
	var cache Cache
	calls := 0
	entry := Ensure(&cache, Options[string]{
		Key:         []string{"balance"},
		StaleTimeMs: 60000,
		Query: func(context.Context, *data.Client) (string, error) {
			calls++
			if calls == 1 {
				return "", errors.New("unavailable")
			}
			return "new", nil
		},
	})
	entry.Seed("old")

	if _, err := entry.Fetch(t.Context(), nil); err == nil {
		t.Fatal("expected failure")
	}
	if data, ok := entry.Get(); !ok || data != "old" {
		t.Fatal(data, ok)
	}
	if entries := cache.Snapshot(); len(entries) != 1 || entries[0].Data != "old" || !entries[0].Error {
		t.Fatal(entries)
	}

	state, err := entry.Refresh(t.Context(), nil)
	if err != nil || state.Data != "new" || calls != 2 {
		t.Fatal(state, err, calls)
	}
}

func TestRequestCacheReusesSettledReadsWithZeroStaleTime(t *testing.T) {
	cache := NewRequestCache()
	privateError := errors.New("private loader error")
	for _, key := range []string{"success", "error"} {
		calls := 0
		options := Options[bool]{Key: []string{key}, Query: func(context.Context, *data.Client) (bool, error) {
			calls++
			if key == "error" {
				return false, privateError
			}
			return false, nil
		}}
		for range 2 {
			state, err := Ensure(cache, options).Refresh(t.Context(), nil)
			if key == "error" {
				if !errors.Is(err, privateError) || state.Error == nil || state.Error.Message != "Query failed" || state.HasData {
					t.Fatal(state, err)
				}
			} else if err != nil || state.Data || !state.HasData {
				t.Fatal(state, err)
			}
		}
		if calls != 1 {
			t.Fatalf("%s runs = %d", key, calls)
		}
	}
}

func TestScopesShareReadsAndPublishOnlyCommittedValues(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		cache := NewRequestCache()
		failed, successful := cache.Scope(), cache.Scope()
		release := make(chan struct{})
		calls := 0
		shared := Options[string]{Key: []string{"shared"}, Query: func(context.Context, *data.Client) (string, error) {
			calls++
			<-release
			return "visible", nil
		}}
		states := make(chan *State[string], 2)
		for _, scope := range []*Cache{failed, successful} {
			go func() {
				state, err := Ensure(scope, shared).Refresh(t.Context(), nil)
				if err != nil {
					t.Error(err)
				}
				states <- state
			}()
			synctest.Wait()
		}
		close(release)

		Ensure(failed, Options[string]{Key: []string{"discarded"}}).Seed("private")
		for range 2 {
			if state := <-states; state == nil || state.Data != "visible" {
				t.Fatal(state)
			}
		}
		if calls != 1 || len(cache.Snapshot()) != 0 {
			t.Fatal(calls, cache.Snapshot())
		}

		successful.Commit()
		if items := cache.Snapshot(); len(items) != 1 || items[0].Data != "visible" {
			t.Fatal(items)
		}
	})
}

func TestScopedReadRetriesWhenTheLoadingSiblingIsCancelled(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		cache := NewRequestCache()
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		calls := 0
		options := Options[string]{Key: []string{"shared"}, Query: func(ctx context.Context, _ *data.Client) (string, error) {
			calls++
			if calls == 1 {
				<-ctx.Done()
				return "", ctx.Err()
			}
			return "ready", nil
		}}

		rejected := cache.Scope()
		go func() {
			if _, err := Ensure(rejected, options).Refresh(ctx, nil); !errors.Is(err, context.Canceled) {
				t.Error(err)
			}
		}()
		synctest.Wait()

		live := cache.Scope()
		go func() {
			state, err := Ensure(live, options).Refresh(t.Context(), nil)
			if err != nil || state.Data != "ready" {
				t.Error(state, err)
			}
			live.Commit()
		}()
		synctest.Wait()
		cancel()
		synctest.Wait()

		if items := cache.Snapshot(); calls != 2 || len(items) != 1 || items[0].Data != "ready" {
			t.Fatal(calls, items)
		}
	})
}

func TestNestedQueryRejectsItsOwnPendingKey(t *testing.T) {
	cache := NewRequestCache()
	var entry Entry[string]
	entry = Ensure(cache, Options[string]{Key: []string{"same"}, Query: func(ctx context.Context, client *data.Client) (string, error) {
		_, err := entry.Refresh(ctx, client)
		return "", err
	}})

	_, err := entry.Refresh(t.Context(), nil)

	if !errors.Is(err, ErrRecursiveQuery) {
		t.Fatal(err)
	}
}
