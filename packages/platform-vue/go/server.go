// Package platform serves generated Vue applications over HTTP.
package platform

import (
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"time"

	"github.com/madeofsun/go-ssr/packages/platform-vue/go/assets"
)

// Client uses either the embedded production build or Vite's transformed
// index.html. Vite serves its own assets and consumes the dev traces.
type Client struct {
	files fs.FS
	vite  io.Reader
}

func Embedded(files fs.FS) Client { return Client{files: files} }
func Vite(shell io.Reader) Client { return Client{vite: shell} }

func (c Client) load(mux *http.ServeMux) ([]byte, error) {
	if c.vite != nil {
		return io.ReadAll(c.vite)
	}

	client, err := fs.Sub(c.files, "dist/client")
	if err != nil {
		return nil, err
	}

	bundles, err := assets.New(client)
	if err != nil {
		return nil, err
	}
	mux.Handle("/assets/", bundles)
	return fs.ReadFile(client, "index.html")
}

// New registers the page handler at / and leaves more specific API routes
// to the application. Only page requests participate in SSR tracing.
func New(client Client, handle func(http.ResponseWriter, *http.Request, *Page)) (*http.ServeMux, error) {
	mux := http.NewServeMux()
	html, err := client.load(mux)
	if err != nil {
		return nil, err
	}

	shell, err := parseShell(string(html))
	if err != nil {
		return nil, err
	}

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		var access *accessLog
		if client.vite != nil {
			access = &accessLog{start: time.Now()}
			r = r.WithContext(access.trace.WithContext(r.Context()))
			defer access.write(r)
		}

		handle(w, r, &Page{shell: shell, w: w, r: r, access: access, Status: http.StatusOK})
	})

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
