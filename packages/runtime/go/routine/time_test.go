package routine

import (
	"context"
	"errors"
	"math"
	"testing"
	"testing/synctest"
	"time"
)

func TestSleep(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		if err := Sleep(t.Context(), 0); err != nil || time.Since(start) != 0 {
			t.Fatal("zero sleep", err)
		}
		if err := Sleep(t.Context(), 25); err != nil || time.Since(start) != 25*time.Millisecond {
			t.Fatal("sleep", err)
		}

		ctx, cancel := context.WithCancel(t.Context())
		time.AfterFunc(5*time.Millisecond, cancel)
		if err := Sleep(ctx, math.MaxInt32); err != context.Canceled || time.Since(start) != 30*time.Millisecond {
			t.Fatal("cancelled sleep", err)
		}
		if err := Sleep(ctx, 0); err != context.Canceled {
			t.Fatal("pre-cancelled sleep", err)
		}
	})
}

func TestTimeoutLifetime(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		parent := t.Context()
		start := time.Now()
		var child context.Context
		failure := errors.New("original failure")

		for _, want := range []error{nil, failure} {
			err := WithTimeout(parent, 100, func(ctx context.Context) error {
				child = ctx
				return want
			})
			if err != want || child.Err() != context.Canceled {
				t.Fatalf("error %v, child %v", err, child.Err())
			}
		}

		err := WithTimeout(parent, 10, func(ctx context.Context) error {
			return WithTimeout(ctx, 100, func(inner context.Context) error {
				if err := Sleep(inner, 200); err != context.DeadlineExceeded {
					t.Fatal("inherited deadline", err)
				}
				time.Sleep(3 * time.Millisecond) // Cleanup continues after cancellation.
				return nil
			})
		})
		if err != context.DeadlineExceeded || time.Since(start) != 13*time.Millisecond || parent.Err() != nil {
			t.Fatalf("error %v, elapsed %v, parent %v", err, time.Since(start), parent.Err())
		}

		ctx, cancel := context.WithCancel(parent)
		time.AfterFunc(time.Millisecond, cancel)
		err = WithTimeout(ctx, 50, func(child context.Context) error {
			<-child.Done()
			return failure
		})
		if err != context.Canceled {
			t.Fatal("late failure hid cancellation", err)
		}
	})
}

func TestTimerInputs(t *testing.T) {
	unreachable := func(context.Context) error {
		t.Fatal("entered a callback without a live deadline")
		return nil
	}

	for _, ms := range []float64{-1, 0.5, math.Inf(1), math.NaN(), math.MaxInt32 + 1} {
		if Sleep(t.Context(), ms) == nil || WithTimeout(t.Context(), ms, unreachable) == nil {
			t.Errorf("accepted invalid milliseconds %v", ms)
		}
	}
	if err := WithTimeout(t.Context(), 0, unreachable); err != context.DeadlineExceeded {
		t.Fatal("zero timeout", err)
	}

	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := WithTimeout(ctx, 0, unreachable); err != context.Canceled {
		t.Fatal("pre-cancelled timeout", err)
	}
}
