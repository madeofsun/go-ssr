package ssr

import "strings"

// Attrs preserves source order, including the original position of an override.
// A missing value still participates in merging so it can suppress a local value.
type Attrs []Attribute

type Attribute struct {
	Name     string
	Original string // Preserve the original spelling until an SVG outlet is known.
	Value    string
	Style    Style
	Omit     bool
	prop     any
}

// A wrapper may render the same attributes at a native outlet and at a
// component outlet. Keep the typed value until the receiving props are known.
type forwardedProp[T formScalar] struct {
	name  string
	value *T
}

func ForwardProp[T formScalar](name, original, htmlName string, value *T, boolean bool) Attribute {
	attr := Attribute{Name: htmlName, Original: original, prop: forwardedProp[T]{name, value}}
	if value == nil {
		attr.Omit = true
		return attr
	}

	model := Scalar(*value)
	if boolean {
		attr.Omit = !model.IncludeChecked()
	} else {
		attr.Value = model.text
	}
	return attr
}

// TakeProp consumes a prop from this outlet only. A later explicit binding
// wins even though the earlier inherited attribute must still be removed.
func TakeProp[T formScalar](attrs *Attrs, name string, fallback *T, override bool) *T {
	// Kebab and camel spellings are distinct attribute keys but can both
	// address the same prop. Consume both, retaining the last value.
	var remaining Attrs
	for i, attr := range *attrs {
		prop, ok := attr.prop.(forwardedProp[T])
		if !ok || prop.name != name {
			if remaining != nil {
				remaining = append(remaining, attr)
			}
			continue
		}

		if remaining == nil {
			remaining = make(Attrs, i, len(*attrs)-1)
			copy(remaining, (*attrs)[:i])
		}
		if override {
			fallback = prop.value
		}
	}
	if remaining != nil {
		*attrs = remaining
	}
	return fallback
}

// A bare Boolean prop casts to true only at the component outlet. A native
// outlet using the same $attrs still receives the original string.
func (a Attribute) WithValue(value string) Attribute {
	a.Value = value
	return a
}

func (a Attribute) WithName(original string) Attribute {
	a.Original = original
	return a
}

// Attributes may have passed through a component before the compiler
// learns that the target element is in the SVG namespace.
func SVGAttrs(attrs Attrs) Attrs {
	var result Attrs
	for i, a := range attrs {
		if a.Original != "" {
			if result == nil {
				result = append(Attrs(nil), attrs...)
			}
			result[i].Name = a.Original
		}
	}

	if result != nil {
		return result
	}
	return attrs
}

func Truthy[T formScalar](value T) bool { return Scalar(value).truthy }

func OptionalTruthy[T formScalar](value *T) bool {
	return value != nil && Truthy(*value)
}

func OptionalAttr[T formScalar](name string, value *T) Attribute {
	return Attribute{Name: name, Omit: value == nil, Value: OptionalText(value)}
}

func OptionalFlag(value *bool) bool {
	return value != nil && *value
}

func MergeAttrs(local, incoming Attrs) Attrs {
	if len(local) == 0 {
		return incoming
	}
	if len(incoming) == 0 {
		return local
	}
	// The same slice may be forwarded to several outlets. Keep inputs immutable.
	result := make(Attrs, len(local), len(local)+len(incoming))
	copy(result, local)
next:
	for _, attr := range incoming {
		for i, prev := range result {
			if prev.Name != attr.Name {
				continue
			}

			switch attr.Name {
			case "class":
				if prev.Value != attr.Value {
					attr.Value = Classes(prev.Value, attr.Value)
				}
			case "style":
				attr.Style = MergeStyle(prev.Style, attr.Style)
			}

			result[i] = attr
			continue next
		}

		result = append(result, attr)
	}

	return result
}

func (b *Buffer) Attrs(attrs Attrs) {
	for _, a := range attrs {
		if a.Omit {
			continue
		}

		switch a.Name {
		case "class":
			b.Attr(a.Name, a.Value)
		case "style":
			b.Attr(a.Name, a.Style.String())
		default:
			b.MergedAttr(a.Name, a.Value)
		}
	}
}

func ClassIf(name string, enabled bool) string {
	if enabled {
		return name
	}
	return ""
}

func Classes(parts ...string) string {
	var first string
	size := 0

	for _, part := range parts {
		if s := ClassString(part); s != "" {
			if first == "" {
				first = s
			} else {
				size++
			}
			size += len(s)
		}
	}

	if size == len(first) {
		return first
	}

	var result strings.Builder
	result.Grow(size)

	for _, part := range parts {
		if s := ClassString(part); s != "" {
			if result.Len() != 0 {
				result.WriteByte(' ')
			}
			result.WriteString(s)
		}
	}

	return result.String()
}

// CSS keys are merged before camelCase is converted to kebab-case.
type Style []Property

type Property struct {
	Name, Value string
	Omit        bool
}

func (s *Style) set(p Property) {
	for i := range *s {
		if (*s)[i].Name == p.Name {
			(*s)[i] = p
			return
		}
	}
	*s = append(*s, p)
}

func MergeStyle(groups ...Style) Style {
	size := 0
	for _, group := range groups {
		size += len(group)
	}

	result := make(Style, 0, size)
	for _, group := range groups {
		for _, p := range group {
			result.set(p)
		}
	}
	return result
}

// ParseStyle handles string members of a style array and merged root styles.
// Keep semicolons in functions such as url(data:...;base64,...) intact.
func ParseStyle(css string) Style {
	var result Style
	for {
		before, rest, ok := strings.Cut(css, "/*")
		if !ok {
			break
		}

		_, after, ok := strings.Cut(rest, "*/")
		if !ok {
			break
		}

		css = before + after
	}

	start, depth := 0, 0
	for i := 0; i <= len(css); i++ {
		if i < len(css) {
			switch css[i] {
			case '(':
				depth++
			case ')':
				if depth > 0 {
					depth--
				}
			}

			if css[i] != ';' || depth > 0 {
				continue
			}
		}

		key, value, ok := strings.Cut(css[start:i], ":")
		if ok && value != "" {
			result.set(Property{Name: strings.TrimSpace(key), Value: strings.TrimSpace(value)})
		}

		start = i + 1
	}

	return result
}

// Vue adds a leading hyphen to webkit-, moz- and ms- after hyphenation.
func vendorProperty(name string) bool {
	for _, prefix := range []string{"webkit", "moz", "ms"} {
		n := len(prefix)
		if len(name) > n && strings.EqualFold(name[:n], prefix) && (name[n] == '-' || name[n] >= 'A' && name[n] <= 'Z') {
			return true
		}
	}
	return false
}

func (s Style) String() string {
	var b strings.Builder
	size := 0
	for _, p := range s {
		if !p.Omit {
			size += len(p.Name) + len(p.Value) + 2
		}
	}

	b.Grow(size)
	for _, p := range s {
		if p.Omit {
			continue
		}

		if strings.HasPrefix(p.Name, "--") {
			b.WriteString(p.Name)
		} else {
			if vendorProperty(p.Name) {
				b.WriteByte('-')
			}

			for i, r := range p.Name {
				if r >= 'A' && r <= 'Z' {
					if i > 0 && p.Name[i-1] != '-' {
						b.WriteByte('-')
					}
					r += 'a' - 'A'
				}
				b.WriteRune(r)
			}
		}

		b.WriteByte(':')
		b.WriteString(p.Value)
		b.WriteByte(';')
	}

	return b.String()
}

func (b *Buffer) TextareaAttrs(attrs Attrs) {
	for i := range attrs {
		if attrs[i].Name != "value" {
			b.Attrs(attrs[i : i+1])
		}
	}
}

// TextareaValue distinguishes an absent key from an explicit empty value.
func (attrs Attrs) TextareaValue(fallback string) string {
	for _, attr := range attrs {
		if attr.Name == "value" {
			return attr.Value
		}
	}
	return fallback
}

func Show(visible bool) Style {
	if visible {
		return nil
	}
	return Style{{Name: "display", Value: "none"}}
}
