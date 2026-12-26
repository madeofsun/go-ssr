// Package ssr implements the subset of Vue SSR used by the playground.
package ssr

import (
	"strings"
	"unicode"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	"github.com/madeofsun/go-ssr/go-forks/pinia"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
)

const (
	FragmentStart = "<!--[-->"
	FragmentEnd   = "<!--]-->"
	EmptyComment  = "<!---->"
)

// Buffer belongs to one render. WriteString takes template literals and trusted v-html.
type Buffer struct {
	strings.Builder
	Pinia   pinia.Root
	queries *colada.Cache
	Route   *router.Route
	slotState
	redirect *strings.Builder
	targets  map[string][]string
	request  *setupState
}

// Keep the identity of the buffer when changing destinations. A parent slot
// callback may still hold the original pointer.
func (b *Buffer) output() *strings.Builder {
	if b.redirect != nil {
		return b.redirect
	}
	return &b.Builder
}

func (b *Buffer) WriteString(s string) (int, error) { return b.output().WriteString(s) }
func (b *Buffer) WriteByte(c byte) error            { return b.output().WriteByte(c) }
func (b *Buffer) Write(p []byte) (int, error)       { return b.output().Write(p) }

// Teleport reserves a position before rendering nested children at the same target.
func (b *Buffer) Teleport(target string, disabled bool, render func()) {
	b.slotMarker("<!--teleport start-->")
	if b.targets == nil {
		b.targets = make(map[string][]string)
	}

	index := len(b.targets[target])
	b.targets[target] = append(b.targets[target], "")
	var part strings.Builder
	part.WriteString("<!--teleport start anchor-->")
	if disabled {
		render()
	} else {
		// Target content must not satisfy the source slot's fallback
		// check. Only the two comment markers remain at the source.
		previous, state := b.redirect, b.slotState
		b.redirect, b.slotState = &part, slotState{}
		render()
		b.redirect, b.slotState = previous, state
	}

	part.WriteString("<!--teleport anchor-->")
	b.targets[target][index] = part.String()
	b.slotMarker("<!--teleport end-->")
}

// Teleports returns rendered fragments keyed by selector. Only the host
// application knows which selectors have real containers in its HTML shell.
func (b *Buffer) Teleports() map[string]string {
	if b.targets == nil {
		return nil
	}
	result := make(map[string]string, len(b.targets))
	for target, parts := range b.targets {
		result[target] = strings.Join(parts, "")
	}
	return result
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
