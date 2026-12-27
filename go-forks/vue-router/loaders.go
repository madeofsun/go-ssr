package router

import (
	"context"
	"errors"
	"maps"
	"slices"
	"sync"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/packages/runtime/go/routine"
	"golang.org/x/sync/errgroup"
)

type Loader func(context.Context, *data.Client, *LoaderLocation) error

type ValueDependencies struct {
	All  bool     `json:"all,omitempty"`
	Keys []string `json:"keys,omitempty"`
}

type LoaderDependencies struct {
	Name     bool              `json:"name,omitempty"`
	Path     bool              `json:"path,omitempty"`
	FullPath bool              `json:"fullPath,omitempty"`
	Params   ValueDependencies `json:"params,omitzero"`
	Query    ValueDependencies `json:"query,omitzero"`
}

type LoaderState struct {
	Name         string             `json:"name"`
	Dependencies LoaderDependencies `json:"dependencies"`
}

// LoaderLocation records reads against one immutable destination. Parallel
// tasks in the same loader share its tracker.
type LoaderLocation struct {
	location *Location
	mu       sync.Mutex
	fields   LoaderDependencies
	params   valueReads
	query    valueReads
}

func (l *LoaderLocation) Name() string {
	l.mu.Lock()
	l.fields.Name = true
	l.mu.Unlock()
	return l.location.Name
}

func (l *LoaderLocation) Path() string {
	l.mu.Lock()
	l.fields.Path = true
	l.mu.Unlock()
	return l.location.Path
}

func (l *LoaderLocation) FullPath() string {
	l.mu.Lock()
	l.fields.FullPath = true
	l.mu.Unlock()
	return l.location.FullPath
}

func (l *LoaderLocation) Params() LoaderValues {
	return LoaderValues{l.location.Params, &l.params}
}

func (l *LoaderLocation) Query() LoaderValues {
	return LoaderValues{l.location.Query, &l.query}
}

type valueReads struct {
	mu   sync.Mutex
	all  bool
	keys map[string]struct{}
}

type LoaderValues struct {
	values Values
	reads  *valueReads
}

func (v LoaderValues) Get(key string) *string {
	v.reads.mu.Lock()
	if !v.reads.all {
		if v.reads.keys == nil {
			v.reads.keys = make(map[string]struct{})
		}
		v.reads.keys[key] = struct{}{}
	}
	v.reads.mu.Unlock()
	return v.values.Get(key)
}

func (v LoaderValues) GetDynamic(key string) *string {
	v.reads.mu.Lock()
	v.reads.all = true
	v.reads.keys = nil
	v.reads.mu.Unlock()
	return v.values.Get(key)
}

func (v *valueReads) dependencies() ValueDependencies {
	return ValueDependencies{All: v.all, Keys: slices.Sorted(maps.Keys(v.keys))}
}

var ErrLoaderSelection = errors.New("router: invalid loader selection")

// RunLoaders runs the selected matched records in one request scope. A nil
// selection runs every matched loader during document rendering.
func (r *Route) RunLoaders(ctx context.Context, query string, selected []string) ([]LoaderState, []colada.Snapshot, error) {
	records := make([]*matcher, 0, len(r.current.Ancestors)+1)
	for _, name := range r.current.Ancestors {
		if record := r.table.named[name]; record.Loader != nil {
			records = append(records, record)
		}
	}
	if r.current.Loader != nil {
		records = append(records, r.current)
	}

	if selected != nil {
		names := make(map[string]bool, len(selected))
		for _, name := range selected {
			names[name] = true
		}
		records = slices.DeleteFunc(records, func(record *matcher) bool { return !names[record.Name] })
		if len(records) != len(selected) {
			return nil, nil, ErrLoaderSelection
		}
	}
	if len(records) == 0 {
		return nil, nil, nil
	}

	app := AppFrom(ctx)
	if app == nil || app.Queries == nil {
		return nil, nil, errors.New("router: missing query cache")
	}

	location := r.location(query)
	if selected != nil {
		// Keep middleware-only reads out of the selected loaders' response.
		scoped := *app
		scoped.Queries = app.Queries.Scope()
		app = &scoped
		ctx = WithApp(ctx, app)
	}
	group, child := errgroup.WithContext(ctx)
	states := make([]LoaderState, len(records))
	for i, record := range records {
		group.Go(func() error {
			to := &LoaderLocation{location: location}
			if err := routine.Err(child); err != nil {
				return err
			}
			if err := routine.Check(child, record.Loader(child, app.Client, to)); err != nil {
				return err
			}
			deps := to.fields
			deps.Params = to.params.dependencies()
			deps.Query = to.query.dependencies()
			states[i] = LoaderState{Name: record.Name, Dependencies: deps}
			return nil
		})
	}
	if err := routine.Check(ctx, group.Wait()); err != nil {
		return nil, nil, err
	}

	if selected == nil {
		return states, nil, nil
	}
	return states, app.Queries.Snapshot(), nil
}
