// Package routine implements structured concurrency for compiled loaders.
package routine

import (
	"context"
	"errors"

	"golang.org/x/sync/errgroup"
)

// ErrParallel hides which sibling happened to fail first. In particular a
// task-local timeout must not be mistaken for an enclosing deadline.
var ErrParallel = errors.New("parallel task failed")

// Result is an intermediate loader value. Only a successful result has a Value.
type Result[T any] struct {
	OK    bool
	Value T
	Err   error
}

// OptionalResult widens a successful scalar or slice to an optional value.
// A failure keeps its original error and has no payload.
func OptionalResult[T any](result *Result[T]) *Result[*T] {
	if !result.OK {
		return &Result[*T]{Err: result.Err}
	}
	return &Result[*T]{OK: true, Value: &result.Value}
}

// MapResult applies a payload conversion only on success. The compiler
// composes these functions to widen nested results without flattening them.
func MapResult[T, U any](convert func(T) U) func(*Result[T]) *Result[U] {
	return func(result *Result[T]) *Result[U] {
		if !result.OK {
			return &Result[U]{Err: result.Err}
		}
		return &Result[U]{OK: true, Value: convert(result.Value)}
	}
}

// Parallel runs each task in a shared child scope. The first error cancels
// siblings. Callers may read their distinct result slots only after we return.
func Parallel(parent context.Context, tasks ...func(context.Context) error) error {
	if err := Err(parent); err != nil {
		return err
	}

	group, child := errgroup.WithContext(parent)
	for _, task := range tasks {
		group.Go(func() error { return task(child) })
	}
	err := group.Wait()
	// Wait always cancels child. Only the parent identifies cancellation
	// that also affects the caller, including cancellation during cleanup.
	if reason := Err(parent); reason != nil {
		return reason
	}
	if err != nil {
		return ErrParallel
	}
	return nil
}
