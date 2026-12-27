package apperror

import (
	"context"
	"errors"
	"fmt"
	"testing"
)

func TestPublicHidesInternalCauses(t *testing.T) {
	denied := New(403, "Denied")
	for _, tt := range []struct {
		err  error
		want Error
	}{
		{fmt.Errorf("private: %w", denied), denied},
		{&denied, denied},
		{context.DeadlineExceeded, Error{504, "Gateway Timeout"}},
		{errors.New("secret"), Error{500, "Internal Server Error"}},
		{Error{200, "private"}, Error{500, "Internal Server Error"}},
	} {
		if got := Public(tt.err); got != tt.want {
			t.Errorf("Public(%v) = %v, want %v", tt.err, got, tt.want)
		}
	}
}
