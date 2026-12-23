package ssr

import "strings"

// Scope carries compiler-generated IDs separately from explicit $attrs.
// Slotted includes the leading space Vue supplies to a slot callback.
type Scope struct {
	Owner, Slotted string
}

// Apply materializes scope attributes for forwarding or further merging.
func (s Scope) Apply(attrs Attrs) Attrs {
	if s.Owner != "" {
		attrs = MergeAttrs(attrs, Attrs{{Name: s.Owner}})
	}
	for _, id := range strings.Fields(s.Slotted) {
		attrs = MergeAttrs(attrs, Attrs{{Name: id}})
	}
	return attrs
}

// RootAttrs can append the usual owner and single slot ID directly. Use
// the ordered merge for duplicate names or chains of forwarded slot IDs.
func (b *Buffer) RootAttrs(attrs Attrs, s Scope) {
	if s == (Scope{}) {
		b.Attrs(attrs)
		return
	}
	if strings.Count(s.Slotted, " ") > 1 {
		b.Attrs(s.Apply(attrs))
		return
	}

	for _, a := range attrs {
		if strings.HasPrefix(a.Name, "data-v-") {
			b.Attrs(s.Apply(attrs))
			return
		}
	}

	b.Attrs(attrs)
	if s.Owner != "" {
		b.WriteByte(' ')
		b.WriteString(s.Owner)
	}

	b.WriteString(s.Slotted)
}
