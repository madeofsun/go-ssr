// Package routine implements structured concurrency for compiled loaders.
package routine

import (
	"context"

	"golang.org/x/sync/errgroup"
)

// Parallel runs each task in a shared child scope. The first error cancels
// siblings. Callers may read their distinct result slots only after we return.
func Parallel(parent context.Context, tasks ...func(context.Context) error) error {
	if err := parent.Err(); err != nil {
		return err
	}

	group, child := errgroup.WithContext(parent)
	for _, task := range tasks {
		group.Go(func() error { return task(child) })
	}
	if err := group.Wait(); err != nil {
		return err
	}
	// Wait always cancels child. Even if every task handled cancellation,
	// only a live parent can accept the results.
	return parent.Err()
}
