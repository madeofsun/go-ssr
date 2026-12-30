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

// LoaderBuffer gives synchronous helpers the task's services and a private
// error slot without sharing a component's buffer or replacing the router app.
func LoaderBuffer(ctx context.Context) *Buffer {
	return &Buffer{request: &setupState{ctx: ctx}}
}

// PluginValue reports a mismatched native provider through the buffered render.
func PluginValue[T any](out *Buffer, key string, path ...string) T {
	raw := out.Service(key)
	for _, field := range path {
		raw = serviceField(raw, field)
	}
	value, ok := raw.(T)
	t := reflect.TypeFor[T]()
	if !ok || (t.Kind() == reflect.Func && reflect.ValueOf(value).IsNil()) {
		if fn, compatible := recordFunction(raw, t); compatible {
			return fn.Interface().(T)
		}
		name := strings.Join(append([]string{key}, path...), ".")
		out.Fail(fmt.Errorf("plugin service %q must provide a %T", name, value))
		// A bad callable must fail the render without invoking a nil function.
		if t.Kind() == reflect.Func {
			return reflect.MakeFunc(t, func([]reflect.Value) []reflect.Value {
				result := make([]reflect.Value, t.NumOut())
				for i := range result {
					result[i] = reflect.Zero(t.Out(i))
					if t.Out(i).Kind() == reflect.Pointer && t.Out(i).Elem().Kind() == reflect.Struct {
						result[i] = reflect.New(t.Out(i).Elem())
					}
				}
				return result
			}).Interface().(T)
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

// A paired provider may name the struct described by the generated function
// signature. Go permits pointer conversions when the layouts agree, ignoring
// JSON tags. Never coerce unrelated scalars or invoke an unchecked function.
func recordFunction(raw any, target reflect.Type) (reflect.Value, bool) {
	fn := reflect.ValueOf(raw)
	if !fn.IsValid() || fn.Kind() != reflect.Func || fn.IsNil() || target.Kind() != reflect.Func {
		return reflect.Value{}, false
	}
	source := fn.Type()
	if source.IsVariadic() || source.NumIn() != target.NumIn() || source.NumOut() != target.NumOut() {
		return reflect.Value{}, false
	}
	compatible := func(from, to reflect.Type) bool {
		return from == to || (from.Kind() == reflect.Pointer && from.Elem().Kind() == reflect.Struct && to.Kind() == reflect.Pointer && from.ConvertibleTo(to))
	}
	for i := 0; i < source.NumIn(); i++ {
		if !compatible(target.In(i), source.In(i)) {
			return reflect.Value{}, false
		}
	}
	for i := 0; i < source.NumOut(); i++ {
		if !compatible(source.Out(i), target.Out(i)) {
			return reflect.Value{}, false
		}
	}
	return reflect.MakeFunc(target, func(args []reflect.Value) []reflect.Value {
		for i, arg := range args {
			args[i] = arg.Convert(source.In(i))
		}
		results := fn.Call(args)
		for i, value := range results {
			results[i] = value.Convert(target.Out(i))
		}
		return results
	}), true
}

// PluginLoader resolves a paired async function from the active task, which
// can have a shorter deadline than its parent component. A mismatched provider
// returns an ordinary loader error, without a shared render buffer write.
func PluginLoader[T any](ctx context.Context, key string, path ...string) T {
	raw := Service(ctx, key)
	for _, field := range path {
		raw = serviceField(raw, field)
	}
	if fn, ok := raw.(T); ok && !reflect.ValueOf(fn).IsNil() {
		return fn
	}
	target := reflect.TypeFor[T]()
	if fn, ok := recordFunction(raw, target); ok {
		return fn.Interface().(T)
	}
	name := strings.Join(append([]string{key}, path...), ".")
	err := fmt.Errorf("plugin service %q must provide a %v", name, target)
	return reflect.MakeFunc(target, func([]reflect.Value) []reflect.Value {
		return []reflect.Value{reflect.Zero(target.Out(0)), reflect.ValueOf(err)}
	}).Interface().(T)
}
