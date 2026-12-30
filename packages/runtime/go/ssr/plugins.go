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
	if ok && (t.Kind() != reflect.Func || !reflect.ValueOf(value).IsNil()) {
		return value
	}

	if (t.Kind() == reflect.Slice || t.Kind() == reflect.Pointer) && raw != nil {
		if convert := adaptRecord(reflect.TypeOf(raw), t, nil); convert != nil {
			result := convert(reflect.ValueOf(raw), nil)
			if result.IsValid() {
				return result.Interface().(T)
			}
			out.Fail(fmt.Errorf("cyclic value in plugin service %q", key))
		}
	}
	if fn, compatible := recordFunction(raw, t, out); compatible {
		return fn.Interface().(T)
	}

	name := strings.Join(append([]string{key}, path...), ".")
	out.Fail(fmt.Errorf("plugin service %q must provide a %T", name, value))
	// A failed render may still evaluate a call or field read before checking Err.
	if t.Kind() == reflect.Func {
		return reflect.MakeFunc(t, func([]reflect.Value) []reflect.Value {
			return pluginResult(t, nil)
		}).Interface().(T)
	}
	if t.Kind() == reflect.Pointer && t.Elem().Kind() == reflect.Struct {
		return reflect.New(t.Elem()).Interface().(T)
	}
	return value
}

func emptyPluginValue(t reflect.Type) reflect.Value {
	if t.Kind() == reflect.Pointer && t.Elem().Kind() == reflect.Struct {
		return reflect.New(t.Elem())
	}
	return reflect.Zero(t)
}

func pluginResult(t reflect.Type, err error) []reflect.Value {
	if err != nil {
		return []reflect.Value{reflect.Zero(t.Out(0)), reflect.ValueOf(err)}
	}

	result := make([]reflect.Value, t.NumOut())
	for i := range result {
		result[i] = emptyPluginValue(t.Out(i))
	}
	return result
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

type recordPair struct {
	from reflect.Type
	to   reflect.Type
}

// An invalid result signals a cyclic value. The active path belongs to one
// invocation, so concurrent calls and siblings can safely share a subtree.
type recordPath map[any]bool
type recordAdapter func(reflect.Value, recordPath) reflect.Value

// A provider may name a record described by an anonymous generated struct.
// Check the full signature before calling it, even for empty or absent lists.
func adaptRecord(from, to reflect.Type, parents map[recordPair]recordAdapter) recordAdapter {
	if from == to {
		return func(v reflect.Value, _ recordPath) reflect.Value { return v }
	}
	if from.Kind() != to.Kind() {
		return nil
	}

	switch from.Kind() {
	case reflect.Pointer:
		if from.Elem().Kind() == reflect.Struct && from.ConvertibleTo(to) {
			return func(v reflect.Value, _ recordPath) reflect.Value { return v.Convert(to) }
		}
		if from.Elem().Kind() != reflect.Slice && from.Elem().Kind() != reflect.Struct {
			return nil
		}
		convert := adaptRecord(from.Elem(), to.Elem(), parents)
		if convert == nil {
			return nil
		}
		return func(v reflect.Value, path recordPath) reflect.Value {
			if v.IsNil() {
				return reflect.Zero(to)
			}
			item := convert(v.Elem(), path)
			if !item.IsValid() {
				return reflect.Value{}
			}
			result := reflect.New(to.Elem())
			result.Elem().Set(item)
			return result
		}
	case reflect.Slice:
		if from.Elem().Kind() != reflect.Struct || to.Elem().Kind() != reflect.Struct {
			return nil
		}
		convert := adaptRecord(from.Elem(), to.Elem(), parents)
		if convert == nil {
			return nil
		}
		// Go allows individual struct conversions, but a slice of named
		// records needs its own backing array. Preserve element order.
		return func(v reflect.Value, path recordPath) reflect.Value {
			result := reflect.MakeSlice(to, v.Len(), v.Len())
			for i := range v.Len() {
				item := convert(v.Index(i), path)
				if !item.IsValid() {
					return reflect.Value{}
				}
				result.Index(i).Set(item)
			}
			return result
		}
	case reflect.Struct:
		if from.ConvertibleTo(to) {
			return func(v reflect.Value, _ recordPath) reflect.Value { return v.Convert(to) }
		}
		return adaptRecordFields(from, to, parents)
	}
	return nil
}

// A field like []Book prevents an outer struct conversion when the plugin
// and the generated code use different names for Book.
func adaptRecordFields(from, to reflect.Type, parents map[recordPair]recordAdapter) recordAdapter {
	if from.NumField() != to.NumField() {
		return nil
	}

	pair := recordPair{from, to}
	if parent := parents[pair]; parent != nil {
		return parent
	}

	// Resolve a recursive field against the converter under construction.
	// Keep checking the other fields before accepting the provider.
	if parents == nil {
		parents = make(map[recordPair]recordAdapter)
	}
	var convert recordAdapter
	parents[pair] = func(v reflect.Value, path recordPath) reflect.Value {
		address := v.Addr().Interface()
		if path[address] {
			return reflect.Value{}
		}
		path[address] = true
		result := convert(v, path)
		delete(path, address)
		return result
	}
	defer delete(parents, pair)

	fields := make([]recordAdapter, from.NumField())
	for i := range fields {
		a, b := from.Field(i), to.Field(i)
		if a.Name != b.Name || !a.IsExported() || !b.IsExported() || a.Anonymous != b.Anonymous {
			return nil
		}
		fields[i] = adaptRecord(a.Type, b.Type, parents)
		if fields[i] == nil {
			return nil
		}
	}
	convert = func(v reflect.Value, path recordPath) reflect.Value {
		if path == nil {
			path = make(recordPath)
		}
		result := reflect.New(to).Elem()
		for i, field := range fields {
			value := field(v.Field(i), path)
			if !value.IsValid() {
				return reflect.Value{}
			}
			result.Field(i).Set(value)
		}
		return result
	}
	return convert
}

func recordFunction(raw any, target reflect.Type, out *Buffer) (reflect.Value, bool) {
	fn := reflect.ValueOf(raw)
	if !fn.IsValid() || fn.Kind() != reflect.Func || fn.IsNil() || target.Kind() != reflect.Func {
		return reflect.Value{}, false
	}
	source := fn.Type()
	if source.IsVariadic() || source.NumIn() != target.NumIn() || source.NumOut() != target.NumOut() {
		return reflect.Value{}, false
	}
	inputs := make([]recordAdapter, source.NumIn())
	for i := range inputs {
		inputs[i] = adaptRecord(target.In(i), source.In(i), nil)
		if inputs[i] == nil {
			return reflect.Value{}, false
		}
	}
	outputs := make([]recordAdapter, source.NumOut())
	for i := range outputs {
		outputs[i] = adaptRecord(source.Out(i), target.Out(i), nil)
		if outputs[i] == nil {
			return reflect.Value{}, false
		}
	}
	cycle := func() []reflect.Value {
		err := fmt.Errorf("cyclic value in plugin function %v", target)
		if out == nil {
			return pluginResult(target, err)
		}
		out.Fail(err)
		return pluginResult(target, nil)
	}
	return reflect.MakeFunc(target, func(args []reflect.Value) []reflect.Value {
		for i, arg := range args {
			args[i] = inputs[i](arg, nil)
			if !args[i].IsValid() {
				return cycle()
			}
		}
		results := fn.Call(args)
		for i, value := range results {
			results[i] = outputs[i](value, nil)
			if !results[i].IsValid() {
				return cycle()
			}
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
	if fn, ok := recordFunction(raw, target, nil); ok {
		return fn.Interface().(T)
	}
	name := strings.Join(append([]string{key}, path...), ".")
	err := fmt.Errorf("plugin service %q must provide a %v", name, target)
	return reflect.MakeFunc(target, func([]reflect.Value) []reflect.Value {
		return pluginResult(target, err)
	}).Interface().(T)
}
