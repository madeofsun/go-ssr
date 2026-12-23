package routine

import (
	"context"
	"errors"
	"testing"
)

func TestFailureWaitsForSiblingCleanup(t *testing.T) {
	parent := t.Context()
	started := make(chan struct{})

	failure := errors.New("original failure")
	var cleaned bool
	err := Parallel(parent, func(ctx context.Context) error {
		close(started)
		<-ctx.Done()
		if !errors.Is(context.Cause(ctx), failure) {
			t.Errorf("unexpected cause: %v", context.Cause(ctx))
		}
		cleaned = true
		return ctx.Err()
	}, func(context.Context) error {
		<-started
		return failure
	})
	if err != failure || !cleaned || parent.Err() != nil {
		t.Fatalf("error %v, cleaned %t, parent %v", err, cleaned, parent.Err())
	}
}

func TestGroupLifetime(t *testing.T) {
	parent, cancel := context.WithCancel(t.Context())
	defer cancel()

	var child context.Context
	err := Parallel(parent, func(ctx context.Context) error {
		child = ctx
		return nil
	})
	if err != nil || child.Err() != context.Canceled || parent.Err() != nil {
		t.Fatalf("error %v, child %v, parent %v", err, child.Err(), parent.Err())
	}

	err = Parallel(parent, func(ctx context.Context) error {
		cancel()
		<-ctx.Done()
		return nil // A fallback cannot suppress parent cancellation.
	})
	if err != context.Canceled {
		t.Fatalf("expected parent cancellation, got %v", err)
	}

	err = Parallel(parent, func(context.Context) error {
		t.Error("started after cancellation")
		return nil
	})
	if err != context.Canceled {
		t.Fatalf("expected early cancellation, got %v", err)
	}
}

// Keep the dashboard's two deadline scopes but finish both tasks immediately.
// This isolates group creation, scheduling and joining from HTTP and JSON.
func BenchmarkDashboardScopes(b *testing.B) {
	check := func(ctx context.Context) error { return ctx.Err() }
	summary := func(ctx context.Context) error { return WithTimeout(ctx, 2000, check) }
	chart := func(ctx context.Context) error { return WithTimeout(ctx, 500, check) }
	b.Run("sequential", func(b *testing.B) {
		ctx := b.Context()
		b.ReportAllocs()

		for b.Loop() {
			if err := summary(ctx); err != nil {
				b.Fatal(err)
			}
			if err := chart(ctx); err != nil {
				b.Fatal(err)
			}
		}
	})

	b.Run("parallel", func(b *testing.B) {
		ctx := b.Context()
		b.ReportAllocs()
		for b.Loop() {
			if err := Parallel(ctx, summary, chart); err != nil {
				b.Fatal(err)
			}
		}
	})
}
