package platform

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"path"
	"slices"
	"strings"
	"sync"

	"github.com/madeofsun/go-ssr/go-forks/pinia"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

// Plugin sets up services and selects public state for a single request.
type Plugin struct {
	Filename  string
	Name      string
	Parallel  bool
	DependsOn []string
	Setup     func(*PluginContext) (Services, error)
}

type Services = ssr.Services

// PluginContext has the host request context and services from prior setup.
type PluginContext struct {
	context.Context
	services Services
	pinia    *pluginPinia
	state    []hydrationValue
}

func (ctx *PluginContext) Service(name string) any {
	return ctx.services[name]
}

// WithPinia grants synchronous access to the request's Pinia root. Keep the
// operation short and perform asynchronous work outside the callback.
func (ctx *PluginContext) WithPinia(use func(*pinia.Root)) {
	ctx.pinia.mu.Lock()
	defer ctx.pinia.mu.Unlock()
	use(ctx.pinia.root)
}

// Publish captures a JSON snapshot during setup.
func (ctx *PluginContext) Publish(key string, value any) error {
	encoded, err := json.Marshal(value)
	if err != nil {
		return fmt.Errorf("encode hydration key %q: %w", key, err)
	}

	return ctx.addState(hydrationValue{key: key, encoded: encoded})
}

// AfterRender selects a JSON value after a successful document render.
func (ctx *PluginContext) AfterRender(key string, collect func() (any, error)) error {
	if collect == nil {
		return fmt.Errorf("missing collector for hydration key %q", key)
	}

	return ctx.addState(hydrationValue{key: key, collect: collect})
}

func (ctx *PluginContext) addState(value hydrationValue) error {
	if value.key == "" {
		return errors.New("missing hydration key")
	}
	if slices.ContainsFunc(ctx.state, func(previous hydrationValue) bool { return previous.key == value.key }) {
		return fmt.Errorf("duplicate hydration key %q", value.key)
	}

	ctx.state = append(ctx.state, value)
	return nil
}

type pluginPinia struct {
	mu   sync.Mutex
	root *pinia.Root
}

type hydrationValue struct {
	key     string
	plugin  string
	encoded json.RawMessage
	collect func() (any, error)
}

type pluginPlan [][]Plugin

func pluginFileName(file string) string {
	name := path.Base(file)
	for _, suffix := range []string{".go.ts", ".ts", ".go"} {
		if stem, ok := strings.CutSuffix(name, suffix); ok {
			return stem
		}
	}
	return name
}

func numberPrefix(file string) string {
	base := path.Base(file)
	end := 0
	for end < len(base) && '0' <= base[end] && base[end] <= '9' {
		end++
	}
	if end == 0 {
		return ""
	}

	return strings.TrimLeft(base[:end-1], "0") + base[end-1:end]
}

func comparePluginFiles(a, b Plugin) int {
	first, second := numberPrefix(a.Filename), numberPrefix(b.Filename)
	if first != second {
		switch {
		case first == "":
			return 1
		case second == "":
			return -1
		case len(first) != len(second):
			return cmp.Compare(len(first), len(second))
		default:
			return cmp.Compare(first, second)
		}
	}
	if order := cmp.Compare(pluginFileName(a.Filename), pluginFileName(b.Filename)); order != 0 {
		return order
	}
	return cmp.Compare(a.Filename, b.Filename)
}

func planPlugins(plugins []Plugin) (pluginPlan, error) {
	pending := slices.Clone(plugins)
	slices.SortStableFunc(pending, comparePluginFiles)
	registered := make(map[string]string, len(pending))
	for index := range pending {
		plugin := &pending[index]
		if plugin.Name == "" && plugin.Filename != "" {
			plugin.Name = pluginFileName(plugin.Filename)
		}
		if plugin.Name == "" {
			return nil, fmt.Errorf("missing plugin name in %q", plugin.Filename)
		}
		if file, exists := registered[plugin.Name]; exists {
			return nil, fmt.Errorf("duplicate plugin name %q in %q and %q", plugin.Name, file, plugin.Filename)
		}
		if plugin.Setup == nil {
			return nil, fmt.Errorf("plugin %q requires setup", plugin.Name)
		}

		registered[plugin.Name] = plugin.Filename
	}

	for _, plugin := range pending {
		for _, dependency := range plugin.DependsOn {
			if _, ok := registered[dependency]; !ok {
				return nil, fmt.Errorf("plugin %q depends on missing plugin %q", plugin.Name, dependency)
			}
		}
	}

	var plan pluginPlan
	complete := make(map[string]bool, len(pending))
	for len(pending) > 0 {
		var batch []Plugin
		for _, plugin := range pending {
			blocked := slices.ContainsFunc(plugin.DependsOn, func(name string) bool { return !complete[name] })
			if blocked {
				continue
			}
			if !plugin.Parallel && len(batch) > 0 {
				break
			}

			batch = append(batch, plugin)
			if !plugin.Parallel {
				break
			}
		}
		if len(batch) == 0 {
			names := make([]string, 0, len(pending))
			for _, plugin := range pending {
				names = append(names, plugin.Name)
			}
			return nil, fmt.Errorf("plugin dependency cycle blocks %s", strings.Join(names, ", "))
		}

		plan = append(plan, batch)
		for _, plugin := range batch {
			complete[plugin.Name] = true
		}
		pending = slices.DeleteFunc(pending, func(plugin Plugin) bool { return complete[plugin.Name] })
	}
	return plan, nil
}

type pluginResult struct {
	services Services
	state    []hydrationValue
}

func (plan pluginPlan) run(ctx context.Context, cancel context.CancelCauseFunc, root *pinia.Root) (Services, []hydrationValue, error) {
	pinia := &pluginPinia{root: root}
	services := make(Services)
	providers := make(map[string]string)
	var state []hydrationValue
	owners := make(map[string]string)
	for _, batch := range plan {
		if err := ctx.Err(); err != nil {
			return nil, nil, err
		}

		results, err := runPluginBatch(ctx, cancel, batch, maps.Clone(services), pinia)
		if err != nil {
			return nil, nil, err
		}

		for index, result := range results {
			name := batch[index].Name
			for key, value := range result.services {
				if previous, exists := providers[key]; exists {
					return nil, nil, fmt.Errorf("duplicate plugin service %q from %s and %s", key, previous, name)
				}
				services[key], providers[key] = value, name
			}
			for _, value := range result.state {
				if previous, exists := owners[value.key]; exists {
					return nil, nil, fmt.Errorf("duplicate hydration key %q from %s and %s", value.key, previous, name)
				}
				value.plugin, owners[value.key] = name, name
				state = append(state, value)
			}
		}
	}

	return services, state, nil
}

func setupPlugin(plugin Plugin, ctx *PluginContext) (result pluginResult, err error) {
	// A panic in a worker cannot reach the host's HTTP recovery middleware.
	defer func() {
		if value := recover(); value != nil {
			if cause, ok := value.(error); ok {
				err = fmt.Errorf("panic: %w", cause)
			} else {
				err = fmt.Errorf("panic: %v", value)
			}
		}
		if err != nil {
			err = fmt.Errorf("plugin %q failed during setup: %w", plugin.Name, err)
		}
	}()
	provided, err := plugin.Setup(ctx)
	return pluginResult{provided, ctx.state}, err
}

func runPluginBatch(ctx context.Context, cancel context.CancelCauseFunc, batch []Plugin, services Services, pinia *pluginPinia) ([]pluginResult, error) {
	if len(batch) == 1 {
		result, err := setupPlugin(batch[0], &PluginContext{Context: ctx, services: services, pinia: pinia})
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return []pluginResult{result}, err
	}

	results := make([]pluginResult, len(batch))
	var group sync.WaitGroup
	for index, plugin := range batch {
		group.Go(func() {
			result, err := setupPlugin(plugin, &PluginContext{Context: ctx, services: services, pinia: pinia})
			if err != nil {
				cancel(err)
				return
			}
			results[index] = result
		})
	}
	group.Wait()
	return results, context.Cause(ctx)
}

func collectPluginState(ctx context.Context, values []hydrationValue) (map[string]json.RawMessage, error) {
	if len(values) == 0 {
		return nil, ctx.Err()
	}

	state := make(map[string]json.RawMessage, len(values))
	for _, value := range values {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		encoded := value.encoded
		if value.collect != nil {
			selected, err := value.collect()
			if err == nil {
				encoded, err = json.Marshal(selected)
			}
			if err != nil {
				return nil, fmt.Errorf("plugin %q failed to collect hydration key %q: %w", value.plugin, value.key, err)
			}
		}
		state[value.key] = encoded
	}

	return state, ctx.Err()
}
