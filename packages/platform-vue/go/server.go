// Package platform serves generated Vue applications over HTTP.
package platform

import (
	"fmt"
	"net"
	"net/http"
	"time"
)

// New registers the page handler at / and leaves more specific API routes
// to the application. Only page requests participate in SSR tracing.
func New(client Client, handle func(http.ResponseWriter, *http.Request, *Page)) (*http.ServeMux, error) {
	app, err := client.load()
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	if app.assets != nil {
		mux.Handle("/assets/", app.assets)
	}
	mux.Handle("/", app.pageHandler("go-ssr.document", nil, nil, handle))
	return mux, nil
}

// Serve announces the bound address to the parent process, including when
// the OS selected a free port for Vite or a test.
func Serve(addr string, handler http.Handler) error {
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}

	fmt.Printf("http://%s\n", listener.Addr())
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	return server.Serve(listener)
}
