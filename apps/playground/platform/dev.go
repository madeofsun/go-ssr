//go:build playground && dev

package main

import (
	"io"
	"net/http"
	"os"
)

const logRequests = true

// Vite supplies the transformed shell at startup and serves all client assets.
func clientAssets() ([]byte, http.Handler, error) {
	shell, err := io.ReadAll(os.Stdin)
	return shell, nil, err
}
