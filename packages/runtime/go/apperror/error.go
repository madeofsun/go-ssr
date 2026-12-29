// Package apperror defines the public error fields shared with the browser.
package apperror

import (
	"context"
	"errors"
	"net/http"
)

type Error struct {
	Status     int    `json:"status"`
	StatusText string `json:"statusText,omitempty"`
	Message    string `json:"message"`
	Cause      error  `json:"-"`
}

func (e Error) Error() string { return e.Message }
func (e Error) Unwrap() error { return e.Cause }

func New(status int, message string) Error {
	return WithDetails(status, "", message, nil)
}

func WithDetails(status int, text, message string, cause error) Error {
	if status < 400 || status > 599 {
		return Error{Status: 500, Message: "Internal Server Error"}
	}
	return Error{Status: status, StatusText: text, Message: message, Cause: cause}
}

// Only explicitly public errors can add text to the serialized message.
func Public(err error) Error {
	var public interface {
		error
		publicDetails() Error
	}
	if errors.As(err, &public) {
		seen := map[*Error]bool{}
		if p, ok := public.(*Error); ok {
			if p == nil {
				return New(500, "Internal Server Error")
			}
			seen[p] = true
		}
		outer := public.publicDetails()
		if outer.Status < 400 || outer.Status > 599 {
			return New(500, "Internal Server Error")
		}
		value := WithDetails(outer.Status, outer.StatusText, outer.Message, nil)
		for cause := outer.Cause; cause != nil; {
			if p, ok := cause.(*Error); ok {
				if p == nil || seen[p] {
					break
				}
				seen[p] = true
			}
			next, ok := cause.(interface{ publicDetails() Error })
			if !ok {
				break
			}
			detail := next.publicDetails()
			if detail.Status < 400 || detail.Status > 599 {
				break
			}
			value.Message += ": " + detail.Message
			cause = detail.Cause
		}
		return value
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return New(http.StatusGatewayTimeout, "Gateway Timeout")
	}
	return New(http.StatusInternalServerError, "Internal Server Error")
}

func (e Error) publicDetails() Error { return e }
