// Package apperror defines the only error fields shared with the browser.
package apperror

import (
	"context"
	"errors"
	"net/http"
)

type Error struct {
	StatusCode    int    `json:"statusCode"`
	StatusMessage string `json:"statusMessage"`
}

func (e Error) Error() string { return e.StatusMessage }

func New(statusCode int, statusMessage string) Error {
	if statusCode < 400 || statusCode > 599 {
		return Error{500, "Internal Server Error"}
	}
	return Error{statusCode, statusMessage}
}

// Public keeps wrapped causes and unknown error messages on the server.
func Public(err error) Error {
	var value Error
	if errors.As(err, &value) {
		return New(value.StatusCode, value.StatusMessage)
	}

	var pointer *Error
	if errors.As(err, &pointer) && pointer != nil {
		return New(pointer.StatusCode, pointer.StatusMessage)
	}

	if errors.Is(err, context.DeadlineExceeded) {
		return Error{http.StatusGatewayTimeout, "Gateway Timeout"}
	}
	return Error{http.StatusInternalServerError, "Internal Server Error"}
}
