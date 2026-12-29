package platform

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

// Hydration is the public state prepared after a successful render.
type Hydration struct {
	Stores  map[string]any
	Queries []colada.Snapshot
}

// Page owns a single request's navigation, Pinia root and render buffer.
type Page struct {
	Out     ssr.Buffer
	OnError func(http.ResponseWriter, error)
	Status  int
	State   State
	// Dehydrate can omit working copies reconstructed from cached queries.
	Dehydrate func(*Hydration)

	w      http.ResponseWriter
	r      *http.Request
	shell  *shell
	access *accessLog

	navigation      bool
	errorPage       ErrorRenderer
	onBoundaryError func(context.Context, error)
	setupPlugins    func() (Services, []hydrationValue, error)
	pluginState     []hydrationValue
	loaders         []router.LoaderState
	appContext      context.Context
}

func (p *Page) ClientOnly() {
	p.w.Header().Set("Content-Type", "text/html; charset=utf-8")
	fmt.Fprint(p.w, p.shell.raw)
}

// Match and Navigate are separate so a handler can validate the query
// and seed request-local stores before running middleware.
func (p *Page) Match(match func(string) *router.Route) bool {
	p.Out.Route = match(p.r.URL.EscapedPath())
	if p.Out.Route == nil {
		if p.errorPage != nil || p.navigation {
			p.WriteError(ErrBlocked)
		} else {
			http.NotFound(p.w, p.r)
		}
		return false
	}
	return true
}

var ErrBlocked = errors.New("navigation blocked")

func (p *Page) fail(err error) {
	if p.OnError != nil {
		p.OnError(p.w, err)
		return
	}
	p.WriteError(err)
}

// WriteError sends a public error in the current handler's response format.
// Hosts can call it from Prepare, Document or OnError after mapping a failure.
func (p *Page) WriteError(err error) {
	if p.navigation {
		p.navigationError(p.w, err)
	} else if p.errorPage != nil {
		p.renderError(err)
	} else if errors.Is(err, context.DeadlineExceeded) {
		http.Error(p.w, "Server rendering timed out", http.StatusGatewayTimeout)
	} else if errors.Is(err, ErrBlocked) {
		p.w.WriteHeader(http.StatusNotFound)
	} else {
		public := apperror.Public(err)
		http.Error(p.w, public.Message, public.Status)
	}
}

// Only client cancellation makes writing a response unnecessary.
func (p *Page) requestEnded() bool {
	err := p.r.Context().Err()
	if err == nil {
		return false
	}
	if !errors.Is(err, context.Canceled) {
		p.fail(err)
	}
	return true
}

// Navigate returns true only when the handler should continue to render.
// OnError can translate navigation and setup failures to application statuses.
func (p *Page) Navigate(client *data.Client) bool {
	if !p.navigate(client, func(path string) {
		p.w.Header().Set("Location", path)
		p.w.WriteHeader(http.StatusFound)
	}) {
		return false
	}

	_, ok := p.runLoaders(nil)
	return ok
}

func (p *Page) navigate(client *data.Client, redirect func(string)) bool {
	ctx := p.r.Context()
	if p.setupPlugins != nil {
		services, state, err := p.setupPlugins()
		if p.requestEnded() {
			return false
		}
		if err != nil {
			p.fail(err)
			return false
		}
		p.pluginState = state
		if len(services) > 0 {
			ctx = ssr.WithServices(ctx, services)
		}
	}

	if p.onBoundaryError != nil {
		ctx = ssr.WithBoundaryReporter(ctx, p.onBoundaryError)
	}
	ctx = p.Out.SetRequest(ssr.WithAssetURLs(ctx, p.shell.assetURLs), client)
	p.appContext = ctx
	decision, err := p.Out.Route.Navigate(ctx, p.r.URL.RawQuery)
	if p.requestEnded() {
		return false
	}
	if err != nil {
		p.fail(err)
		return false
	}
	if decision == nil {
		return true
	}

	if decision.Blocked {
		p.fail(ErrBlocked)
	} else {
		redirect(decision.Path)
	}
	return false
}

func (p *Page) runLoaders(selected []string) ([]colada.Snapshot, bool) {
	states, queries, err := p.Out.Route.RunLoaders(p.appContext, p.r.URL.RawQuery, selected)
	if p.requestEnded() {
		return nil, false
	}
	var result *router.Reroute
	if errors.As(err, &result) {
		if selected != nil {
			p.writeNavigation(navigationResponse{Redirect: result.Path, Cancelled: result.Cancelled})
		} else if result.Cancelled {
			p.fail(ErrBlocked)
		} else {
			p.w.Header().Set("Location", result.Path)
			p.w.WriteHeader(http.StatusFound)
		}
		return nil, false
	}
	if errors.Is(err, router.ErrLoaderSelection) {
		http.Error(p.w, "invalid loader selection", http.StatusBadRequest)
		return nil, false
	}
	if err != nil {
		p.fail(err)
		return nil, false
	}

	p.loaders = states
	return queries, true
}

// Render buffers the entire page so a failed setup never publishes partial state.
func (p *Page) Render(render func(*ssr.Buffer)) {
	if p.access != nil {
		p.access.renderStart = time.Now()
	}
	render(&p.Out)
	if p.access != nil {
		p.access.renderEnd = time.Now()
	}

	if p.requestEnded() {
		return
	}
	if err := p.Out.Err(); err != nil {
		p.fail(err)
		return
	}
	state, err := collectPluginState(p.r.Context(), p.pluginState)
	if p.requestEnded() {
		return
	}
	if err != nil {
		p.fail(err)
		return
	}
	if err := p.shell.write(p, state); err != nil {
		http.Error(p.w, err.Error(), http.StatusInternalServerError)
	}
}
