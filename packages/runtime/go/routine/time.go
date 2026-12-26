package routine

import (
	"context"
	"errors"
	"math"
	"time"
)

// Use the same whole milliseconds that fit JS timers. Check the range
// before converting a shared number to a native duration.
func duration(ms float64) (time.Duration, error) {
	if ms < 0 || ms > math.MaxInt32 || ms != math.Trunc(ms) {
		return 0, errors.New("expected integer milliseconds from 0 to 2147483647")
	}
	return time.Duration(ms) * time.Millisecond, nil
}

// Err checks the clock as well as the cancellation signal. After synchronous
// work the deadline may have passed before the timer goroutine has run.
func Err(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if deadline, ok := ctx.Deadline(); ok && !time.Now().Before(deadline) {
		return context.DeadlineExceeded
	}
	return nil
}

// Check gives the enclosing scope precedence over the operation's outcome.
func Check(ctx context.Context, err error) error {
	if reason := Err(ctx); reason != nil {
		return reason
	}
	return err
}

// Finish checks cancellation after the caller has evaluated its return
// expression, including any synchronous computation in that expression.
func Finish[T any](ctx context.Context, value T) (T, error) {
	if err := Err(ctx); err != nil {
		var zero T
		return zero, err
	}
	return value, nil
}

// Sleep waits in the current goroutine and stops promptly on cancellation.
func Sleep(ctx context.Context, ms float64) error {
	if err := Err(ctx); err != nil {
		return err
	}

	delay, err := duration(ms)
	if err != nil || delay == 0 {
		return err
	}

	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
	case <-timer.C:
	}
	return Err(ctx)
}

// WithTimeout runs task synchronously. A timed-out callback must finish
// cleanup before its caller can handle the deadline or read a result.
func WithTimeout(parent context.Context, ms float64, task func(context.Context) error) error {
	if err := Err(parent); err != nil {
		return err
	}

	delay, err := duration(ms)
	if err != nil {
		return err
	}

	child, cancel := context.WithTimeout(parent, delay)
	defer cancel()
	if err := Err(child); err != nil {
		return err
	}

	return Check(child, task(child))
}
