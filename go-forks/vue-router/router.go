// Package router matches the path expressions emitted by Vue Router at build time.
package router

import (
	"net/url"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

// Records are generated in Vue Router's priority order. Ancestors contains
// only rendered layouts. ParentKeys also counts componentless folders.
// IndexChildren lists the routes that activate a componentless parent's index link.
type Record struct {
	Name          string
	Pattern       string
	Segments      []string
	Ancestors     []string
	Index         bool
	IndexChildren []string
	ParentKeys    int
	Middleware    []Middleware
	Loader        Loader
}

type segment struct {
	text                                 string
	param, repeatable, optional, inherit bool
}

type matcher struct {
	Record
	re    *regexp.Regexp
	parts []segment
}

// Table is immutable after initialization and shared across requests.
type Table struct {
	ordered []*matcher
	named   map[string]*matcher
}

func NewTable(records []Record) *Table {
	table := &Table{named: make(map[string]*matcher, len(records))}
	for _, record := range records {
		m := &matcher{Record: record, re: regexp.MustCompile(record.Pattern)}
		count := 0

		for _, raw := range record.Segments {
			part := segment{text: raw}
			if strings.HasPrefix(raw, ":") {
				part.param = true
				part.text = strings.TrimSuffix(strings.TrimRight(raw[1:], "?*+"), "(.*)")
				part.optional = strings.HasSuffix(raw, "?") || strings.HasSuffix(raw, "*")
				part.repeatable = strings.HasSuffix(raw, "+") || strings.HasSuffix(raw, "*")
				part.inherit = !part.optional || count < record.ParentKeys
				count++
			}

			m.parts = append(m.parts, part)
		}

		if m.re.NumSubexp() != count {
			panic("router: inconsistent matcher for " + record.Name)
		}

		table.ordered = append(table.ordered, m)
		table.named[record.Name] = m
	}

	return table
}

type Route struct {
	Name    string
	Path    string
	Params  map[string]string
	Lists   map[string][]string
	table   *Table
	current *matcher
}

func (r *Route) Optional(key string) *string {
	if value, ok := r.Params[key]; ok {
		return &value
	}
	return nil
}

func (r *Route) OptionalList(key string) *[]string {
	if value, ok := r.Lists[key]; ok {
		return &value
	}
	return nil
}

// A required :parts(.*)+ can match a trailing slash. Its empty capture
// renders no v-for rows, but must remain distinct from an absent parameter.
func decodeList(raw string) ([]string, bool) {
	if raw == "" {
		return []string{}, true
	}

	items := strings.Split(raw, "/")
	for i, item := range items {
		value, err := url.PathUnescape(item)
		if err != nil || !utf8.ValidString(value) {
			return nil, false
		}
		items[i] = value
	}

	return items, true
}

// Match accepts an escaped path without query or fragment. Repeatable params
// split before decoding. A scalar catch-all keeps the entire suffix.
func (t *Table) Match(path string) *Route {
	if !strings.HasPrefix(path, "/") {
		return nil
	}

	for _, m := range t.ordered {
		values := m.re.FindStringSubmatch(path)
		if values == nil {
			continue
		}

		r := &Route{Name: m.Name, Path: path, table: t, current: m}
		for _, part := range m.parts {
			if !part.param {
				continue
			}

			values = values[1:]
			raw := values[0]
			if raw == "" && part.optional {
				continue
			}

			if part.repeatable {
				items, ok := decodeList(raw)
				if !ok {
					return nil
				}
				if r.Lists == nil {
					r.Lists = make(map[string][]string)
				}
				r.Lists[part.text] = items
			} else {
				value, err := url.PathUnescape(raw)
				if err != nil || !utf8.ValidString(value) {
					return nil
				}
				if r.Params == nil {
					r.Params = make(map[string]string)
				}
				r.Params[part.text] = value
			}
		}

		return r
	}

	return nil
}

// Vue Router uses encodeURI for path parameters, additionally escaping
// slash, hash and question mark and preserving pipe and square brackets.
func writeParam(b *strings.Builder, value string) {
	const hex = "0123456789ABCDEF"
	for i := 0; i < len(value); i++ {
		c := value[i]
		alphanumeric := c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9'
		if alphanumeric || strings.IndexByte("-_.!~*'();,:@&=+$[]|", c) >= 0 {
			b.WriteByte(c)
		} else {
			b.WriteByte('%')
			b.WriteByte(hex[c>>4])
			b.WriteByte(hex[c&15])
		}
	}
}

// Params distinguishes omitted keys (eligible for inheritance) from explicit
// nil values (remove an optional param). Scalars have one element.
type Params map[string][]string

func Scalar(value *string) []string {
	if value == nil {
		return nil
	}
	return []string{*value}
}

func List(value *[]string) []string {
	if value == nil {
		return nil
	}
	return *value
}

func (r *Route) Link(name string, params Params) (href string, active, exact bool) {
	target := r.table.named[name]
	if target == nil {
		panic("router: unknown compiled route " + name)
	}

	n := len(target.Segments)
	parentIndex := target.Index && n < len(r.current.Segments) && slices.Equal(target.Segments, r.current.Segments[:n])
	active = target == r.current || slices.Contains(r.current.Ancestors, name) || parentIndex ||
		slices.Contains(target.IndexChildren, r.current.Name)

	var path strings.Builder
	keys := 0

	for _, part := range target.parts {
		if !part.param {
			path.WriteByte('/')
			path.WriteString(part.text)
			continue
		}

		key := part.text
		values, supplied := params[key]
		if !supplied && part.inherit {
			if part.repeatable {
				values = r.Lists[key]
			} else if value, ok := r.Params[key]; ok {
				values = []string{value}
			}
		}

		if values == nil && part.optional {
			continue
		}
		keys++
		if part.repeatable {
			current, ok := r.Lists[key]
			active = active && ok && slices.Equal(current, values)
		} else {
			current, ok := r.Params[key]
			active = active && ok && len(values) == 1 && current == values[0]
		}

		if len(values) == 1 && values[0] == "" && part.optional {
			continue
		}

		for _, value := range values {
			path.WriteByte('/')
			writeParam(&path, value)
		}
	}

	if path.Len() == 0 {
		path.WriteByte('/')
	}
	return path.String(), active, active && target == r.current && keys == len(r.Params)+len(r.Lists)
}
