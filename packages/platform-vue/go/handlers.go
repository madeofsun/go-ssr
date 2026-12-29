package platform

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/platform-vue/go/assets"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

// Client uses either the embedded production build or Vite's transformed
// index.html. Vite serves its own assets and consumes the dev traces.
type Client struct {
	files fs.FS
	vite  io.Reader
}

func Embedded(files fs.FS) Client { return Client{files: files} }
func Vite(shell io.Reader) Client { return Client{vite: shell} }

type clientBuild struct {
	shell  *shell
	assets *assets.Handler
	dev    bool
}

func (c Client) load() (clientBuild, error) {
	if c.vite != nil {
		html, err := io.ReadAll(c.vite)
		if err != nil {
			return clientBuild{}, err
		}

		shell, err := parseShell(string(html))
		return clientBuild{shell: shell, dev: true}, err
	}

	if c.files == nil {
		return clientBuild{}, errors.New("embed the client build or provide a Vite shell")
	}

	client, err := fs.Sub(c.files, "dist/client")
	if err != nil {
		return clientBuild{}, err
	}

	bundles, err := assets.New(client)
	if err != nil {
		return clientBuild{}, err
	}

	html, err := fs.ReadFile(client, "index.html")
	if err != nil {
		return clientBuild{}, err
	}

	shell, err := parseShell(string(html))
	if err != nil {
		return clientBuild{}, err
	}
	if err := shell.loadRouteAssets(client); err != nil {
		return clientBuild{}, err
	}

	return clientBuild{shell: shell, assets: bundles}, nil
}

// Handlers are mounted by the host. Assets is nil when Vite serves the client.
type Handlers struct {
	Document   http.Handler
	Navigation http.Handler
	Assets     *assets.Handler
}

// Mount installs the default routes. Hosts can also wrap each handler separately.
func (h Handlers) Mount(mux *http.ServeMux) {
	h.Assets.Mount(mux)
	mux.Handle("/__data/", http.StripPrefix("/__data", h.Navigation))
	mux.Handle("/", h.Document)
}

// HandlerOptions configures the shared route lifecycle and its two responses.
type HandlerOptions struct {
	Match      func(string) *router.Route
	DataClient *data.Client
	Plugins    []Plugin
	ErrorPage  ErrorRenderer
	// OnBoundaryError observes recovered failures before their details are sanitized.
	OnBoundaryError func(context.Context, error)
	// Prepare runs after a route matches and before its middleware. It may seed
	// request-local state or write a response and return false to stop.
	Prepare func(http.ResponseWriter, *http.Request, *Page) bool
	// Document runs after route middleware allows navigation. Call Page.Render
	// to write the document, or write your own response.
	Document func(http.ResponseWriter, *http.Request, *Page)
	// NavigationData returns explicitly public data after route middleware
	// allows navigation. A nil callback or result produces an empty JSON object.
	NavigationData func(*http.Request, *Page) (any, error)
	Logger         Logger
	Tracer         Tracer
}

// NewHandlers serves GET and HEAD requests. Both page handlers expect the
// route's escaped path and query in the request URL. Use http.StripPrefix
// when mounting Navigation under a prefix and apply host auth to both.
func NewHandlers(client Client, options HandlerOptions) (Handlers, error) {
	if options.Match == nil || options.Document == nil {
		return Handlers{}, errors.New("a route matcher and document callback are required")
	}

	plugins, err := planPlugins(options.Plugins)
	if err != nil {
		return Handlers{}, err
	}

	app, err := client.load()
	if err != nil {
		return Handlers{}, err
	}

	document := options.routeHandler(app, plugins, false, func(page *Page) {
		if page.Navigate(options.DataClient) {
			options.Document(page.w, page.r, page)
		}
	})
	navigation := options.routeHandler(app, plugins, true, options.serveNavigation)
	return Handlers{Document: document, Navigation: navigation, Assets: app.assets}, nil
}

func (options HandlerOptions) routeHandler(app clientBuild, plugins pluginPlan, navigation bool, serve func(*Page)) http.Handler {
	operation := "go-ssr.document"
	if navigation {
		operation = "go-ssr.navigation"
	}
	return app.pageHandler(operation, options.Logger, options.Tracer, func(w http.ResponseWriter, r *http.Request, page *Page) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		page.navigation = navigation
		if !navigation {
			page.errorPage = options.ErrorPage
			page.onBoundaryError = options.OnBoundaryError
		}
		if !page.Match(options.Match) {
			return
		}
		if options.Prepare != nil && !options.Prepare(w, r, page) {
			return
		}

		if len(plugins) > 0 {
			// Successful plugins may use their context in AfterRender collectors.
			ctx, cancel := context.WithCancelCause(r.Context())
			defer cancel(nil)
			page.setupPlugins = func() (Services, []hydrationValue, error) {
				return plugins.run(ctx, cancel, &page.Out.Pinia)
			}
		}
		serve(page)
	})
}

type navigationResponse struct {
	Cancelled bool                 `json:"cancelled,omitempty"`
	Data      any                  `json:"data,omitempty"`
	Redirect  string               `json:"redirect,omitempty"`
	Queries   []colada.Snapshot    `json:"queries,omitempty"`
	Loaders   []router.LoaderState `json:"loaders,omitempty"`
}

func (options HandlerOptions) serveNavigation(page *Page) {
	var selected []string
	if headers := page.r.Header.Values("x-route-loaders"); len(headers) != 0 {
		if len(headers) != 1 || json.Unmarshal([]byte(headers[0]), &selected) != nil || len(selected) == 0 {
			http.Error(page.w, "invalid loader selection", http.StatusBadRequest)
			return
		}
	}

	if !page.navigate(options.DataClient, func(path string) {
		page.writeNavigation(navigationResponse{Redirect: path})
	}) {
		return
	}

	var queries []colada.Snapshot
	if selected != nil {
		var ok bool
		queries, ok = page.runLoaders(selected)
		if !ok {
			return
		}
	}

	var value any
	if options.NavigationData != nil {
		var err error
		value, err = options.NavigationData(page.r, page)
		if page.requestEnded() {
			return
		}
		if err != nil {
			page.fail(err)
			return
		}
	}

	page.writeNavigation(navigationResponse{Data: value, Queries: queries, Loaders: page.loaders})
}

func (p *Page) writeNavigation(response navigationResponse) {
	body, err := json.Marshal(response)
	if p.requestEnded() {
		return
	}
	if err != nil {
		p.fail(err)
		return
	}

	p.w.Header().Set("Content-Type", "application/json")
	p.w.WriteHeader(http.StatusOK)
	if p.r.Method != http.MethodHead {
		p.w.Write(body)
	}
}
