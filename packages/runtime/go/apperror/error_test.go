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
		{context.DeadlineExceeded, Error{Status: 504, Message: "Gateway Timeout"}},
		{errors.New("secret"), Error{Status: 500, Message: "Internal Server Error"}},
		{Error{Status: 200, Message: "private"}, Error{Status: 500, Message: "Internal Server Error"}},
	} {
		if got := Public(tt.err); got != tt.want {
			t.Errorf("Public(%v) = %v, want %v", tt.err, got, tt.want)
		}
	}
}

func TestPublicIncludesOnlyDisclosedCauses(t *testing.T) {
	cause := WithDetails(403, "", "Access denied", errors.New("private"))
	err := WithDetails(403, "Forbidden", "Cannot edit", cause)
	got := Public(err)
	if got.Message != "Cannot edit: Access denied" || got.StatusText != "Forbidden" || got.Cause != nil {
		t.Fatalf("public error: %#v", got)
	}
}
