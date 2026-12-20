// Package ssr implements the subset of Vue SSR used by the playground.
package ssr

import (
	"strings"
	"unicode"
)

const (
	FragmentStart = "<!--[-->"
	FragmentEnd   = "<!--]-->"
	EmptyComment  = "<!---->"
)

// Buffer belongs to one render. Only trusted template literals go to WriteString.
type Buffer struct {
	strings.Builder
	slotState
}

// Text escapes both text and attribute values using Vue's exact entities.
func (b *Buffer) Text(s string) {
	start := 0
	for i := 0; i < len(s); i++ {
		var entity string
		switch s[i] {
		case '&':
			entity = "&amp;"
		case '<':
			entity = "&lt;"
		case '>':
			entity = "&gt;"
		case '"':
			entity = "&quot;"
		case '\'':
			entity = "&#39;"
		default:
			continue
		}
		b.WriteString(s[start:i])
		b.WriteString(entity)
		start = i + 1
	}
	b.WriteString(s[start:])
}

// Attr writes a string binding with a compile-time attribute name.
func (b *Buffer) Attr(name, value string) {
	b.WriteByte(' ')
	b.WriteString(name)
	b.WriteString(`="`)
	b.Text(value)
	b.WriteByte('"')
}

// BoolAttr is for HTML boolean attributes, not enumerated or ARIA attributes.
func (b *Buffer) BoolAttr(name string, enabled bool) {
	if enabled {
		b.WriteByte(' ')
		b.WriteString(name)
	}
}

// MergedAttr matches Vue's ssrRenderAttrs for a string in a merged props object.
// Direct ssrRenderAttr bindings keep the quotes even when the value is empty.
func (b *Buffer) MergedAttr(name, value string) {
	if value == "" {
		b.WriteByte(' ')
		b.WriteString(name)
		return
	}
	b.Attr(name, value)
}

// ClassString trims a single class string with JavaScript's whitespace rules.
// Attribute escaping still happens at the output boundary.
func ClassString(s string) string {
	return strings.TrimFunc(s, func(r rune) bool {
		return r == '\uFEFF' || (r != '\u0085' && unicode.IsSpace(r))
	})
}
