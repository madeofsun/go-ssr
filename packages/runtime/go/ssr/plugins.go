package ssr

import (
	"context"
	"fmt"
)

// Services contains values provided by plugins for one request.
type Services map[string]any

type servicesKey struct{}

func WithServices(ctx context.Context, services Services) context.Context {
	return context.WithValue(ctx, servicesKey{}, services)
}

// Service reads a plugin service in route middleware or async setup.
func Service(ctx context.Context, name string) any {
	services, _ := ctx.Value(servicesKey{}).(Services)
	return services[name]
}

// Service reads a plugin service during native rendering.
func (b *Buffer) Service(name string) any {
	if b.request == nil || b.request.ctx == nil {
		return nil
	}

	return Service(b.request.ctx, name)
}

// PluginValue reports a mismatched native provider through the buffered render.
func PluginValue[T string | bool | float64](out *Buffer, key string) T {
	value, ok := out.Service(key).(T)
	if !ok {
		out.Fail(fmt.Errorf("plugin service %q must provide a %T", key, value))
	}
	return value
}
