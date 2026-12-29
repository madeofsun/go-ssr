package router

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	"github.com/madeofsun/go-ssr/go-forks/pinia"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

// App carries the same request-local instances through middleware and setup.
// Only the sequential owner may access Pinia.
type App struct {
	loaderEntries *sync.Map
	Queries       *colada.Cache
	Pinia         *pinia.Root
	Client        *data.Client
	Route         *Route
}

type appKey struct{}

func WithApp(parent context.Context, app *App) context.Context {
	if app != nil && app.loaderEntries == nil {
		local := *app
		local.loaderEntries = new(sync.Map)
		app = &local
	}
	return context.WithValue(parent, appKey{}, app)
}

func AppFrom(ctx context.Context) *App {
	app, _ := ctx.Value(appKey{}).(*App)
	return app
}

type Values map[string]string

func (v Values) Get(key string) *string {
	if value, ok := v[key]; ok {
		return &value
	}
	return nil
}

type Location struct {
	Name, Path, FullPath string
	Params, Query        Values
}

type Middleware func(context.Context, *data.Client, *Location, *Location) (*Decision, error)

// A nil decision continues to the next middleware.
type Decision struct {
	Blocked    bool
	Path, Name string
	Params     Params
}

func Allow(ok bool) *Decision {
	if ok {
		return nil
	}
	return &Decision{Blocked: true}
}

const maxRedirects = 10

var (
	ErrRedirect = errors.New("router: invalid internal redirect")
	ErrLoop     = errors.New("router: redirect loop or too many redirects")
)

// Like the browser adapter, expose the first value, including bare flags.
// Vue Router tolerates unparseable escapes and decodes '+' as space.
func queryValues(query string) Values {
	if query == "" {
		return nil
	}

	decode := func(s string) string {
		s = strings.ReplaceAll(s, "+", " ")
		if decoded, err := url.PathUnescape(s); err == nil && utf8.ValidString(decoded) {
			return decoded
		}
		return s
	}

	values := Values{}
	for pair := range strings.SplitSeq(query, "&") {
		key, value, _ := strings.Cut(pair, "=")
		key = decode(key)
		if _, seen := values[key]; !seen {
			values[key] = decode(value)
		}
	}

	return values
}

func (r *Route) location(query string) *Location {
	full := r.Path
	if query != "" {
		full += "?" + query
	}

	params := Values(r.Params)
	if len(r.Lists) != 0 {
		params = Values{}
		for k, v := range r.Params {
			params[k] = v
		}

		for k, vs := range r.Lists {
			if len(vs) > 0 {
				params[k] = vs[0]
			} else {
				// Vue Router represents an empty required catch-all as "".
				params[k] = ""
			}
		}
	}

	return &Location{Name: r.Name, Path: r.Path, FullPath: full, Params: params, Query: queryValues(query)}
}

func (r *Route) run(ctx context.Context, to *Location) (*Decision, error) {
	app := AppFrom(ctx)
	if app == nil || app.Pinia == nil {
		return nil, errors.New("router: missing app context")
	}

	if app.Route != r {
		// Follow redirects without changing the original request's route.
		next := *app
		next.Route = r
		ctx = WithApp(ctx, &next)
	}

	for _, fn := range r.current.Middleware {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		decision, err := fn(ctx, app.Client, to, nil)
		if cancelled := ctx.Err(); cancelled != nil {
			return nil, cancelled
		}
		if err != nil || decision != nil {
			return decision, err
		}
	}

	return nil, ctx.Err()
}

func validTarget(target string) bool {
	if !strings.HasPrefix(target, "/") || strings.HasPrefix(target, "//") || strings.ContainsAny(target, "\\#") {
		return false
	}

	for _, c := range target {
		if c <= ' ' || c >= 127 {
			return false
		}
	}

	path, _, _ := strings.Cut(target, "?")
	for part := range strings.SplitSeq(path, "/") {
		decoded, err := url.PathUnescape(part)
		if err != nil || !utf8.ValidString(decoded) || decoded == "." || decoded == ".." {
			return false
		}
	}
	return true
}

func (r *Route) redirectTarget(decision *Decision) (string, error) {
	if decision.Name == "" {
		return decision.Path, nil
	}

	dest := r.table.named[decision.Name]
	if dest == nil {
		return "", ErrRedirect
	}

	for _, part := range dest.parts {
		if !part.param || part.optional {
			continue
		}

		values := decision.Params[part.text]
		if len(values) == 0 || (len(values) == 1 && values[0] == "") {
			return "", ErrRedirect
		}
	}

	// A redirect has no previous params to inherit from SSR.
	start := Route{table: r.table, current: r.current}
	target, _, _ := start.Link(decision.Name, decision.Params)
	return target, nil
}

// Navigate checks the entire redirect chain before sending one HTTP response.
// An initial request has no previous route, even when following a redirect.
func (r *Route) Navigate(ctx context.Context, query string) (*Decision, error) {
	seen := map[string]bool{}
	for {
		to := r.location(query)
		if seen[to.FullPath] || len(seen) > maxRedirects {
			return nil, ErrLoop
		}

		seen[to.FullPath] = true
		decision, err := r.run(ctx, to)
		if err != nil {
			return nil, err
		}

		if decision == nil {
			if len(seen) > 1 {
				return &Decision{Path: to.FullPath}, nil
			}
			return nil, nil
		}
		if decision.Blocked {
			return decision, nil
		}

		target, err := r.redirectTarget(decision)
		if err != nil || !validTarget(target) {
			return nil, ErrRedirect
		}

		path, raw, _ := strings.Cut(target, "?")
		r, query = r.table.Match(path), raw
		if r == nil {
			return nil, ErrRedirect
		}
	}
}
