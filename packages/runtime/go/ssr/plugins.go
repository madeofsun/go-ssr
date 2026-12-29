package ssr

import (
	"context"
	"fmt"
	"reflect"
	"strings"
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
func PluginValue[T any](out *Buffer, key string, path ...string) T {
	raw := out.Service(key)
	for _, field := range path {
		raw = serviceField(raw, field)
	}
	value, ok := raw.(T)
	if !ok {
		name := strings.Join(append([]string{key}, path...), ".")
		out.Fail(fmt.Errorf("plugin service %q must provide a %T", name, value))
		// A bad callable must fail the render without invoking a nil function.
		t := reflect.TypeFor[T]()
		if t.Kind() == reflect.Func {
			return reflect.MakeFunc(t, func([]reflect.Value) []reflect.Value { return []reflect.Value{reflect.Zero(t.Out(0))} }).Interface().(T)
		}
	}
	return value
}

func serviceField(raw any, field string) any {
	v := reflect.Indirect(reflect.ValueOf(raw))
	if !v.IsValid() {
		return nil
	}
	if v.Kind() == reflect.Map && v.Type().Key().Kind() == reflect.String {
		item := v.MapIndex(reflect.ValueOf(field).Convert(v.Type().Key()))
		if item.IsValid() {
			return item.Interface()
		}
	}
	if v.Kind() != reflect.Struct {
		return nil
	}
	for i := 0; i < v.NumField(); i++ {
		f := v.Type().Field(i)
		if !f.IsExported() {
			continue
		}
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		if name == field || name == "" && strings.EqualFold(f.Name, field) {
			return v.Field(i).Interface()
		}
	}
	return nil
}
