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

// Sleep waits in the current goroutine and stops promptly on cancellation.
func Sleep(ctx context.Context, ms float64) error {
	if err := ctx.Err(); err != nil {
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
	return ctx.Err()
}

// WithTimeout runs task synchronously. A timed-out callback must finish
// cleanup before its caller can handle the deadline or read a result.
func WithTimeout(parent context.Context, ms float64, task func(context.Context) error) error {
	if err := parent.Err(); err != nil {
		return err
	}

	delay, err := duration(ms)
	if err != nil {
		return err
	}

	child, cancel := context.WithTimeout(parent, delay)
	defer cancel()
	if err := child.Err(); err != nil {
		return err
	}

	err = task(child)
	if reason := child.Err(); reason != nil {
		return reason
	}
	return err
}
