// Package ssr implements the subset of Vue SSR used by the playground.
package ssr

import (
	"context"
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
	head []headPart
	strings.Builder
	Pinia   pinia.Root
	queries *colada.Cache
	Route   *router.Route
	slotState
	redirect    *strings.Builder
	targets     []teleportPart
	batch       *renderBatch
	activeBatch context.Context
	request     *setupState
}

func (b *Buffer) output() *strings.Builder {
	if b.redirect != nil {
		return b.redirect
	}
	return &b.Builder
}

func (b *Buffer) WriteString(s string) (int, error) { return b.output().WriteString(s) }
func (b *Buffer) WriteByte(c byte) error            { return b.output().WriteByte(c) }
func (b *Buffer) Write(p []byte) (int, error)       { return b.output().Write(p) }

type teleportPart struct {
	target string
	html   string
	child  *Buffer
}

// Teleport reserves a position before rendering nested children at the same target.
func (b *Buffer) Teleport(target string, disabled bool, render func()) {
	b.slotMarker("<!--teleport start-->")
	index := len(b.targets)
	b.targets = append(b.targets, teleportPart{target: target})
	var part strings.Builder
	part.WriteString("<!--teleport start anchor-->")
	if disabled {
		render()
	} else {
		// Target content must not satisfy the source slot's fallback.
		b.renderRegion(&part, slotState{}, render)
	}

	part.WriteString("<!--teleport anchor-->")
	b.targets[index].html = part.String()
	b.slotMarker("<!--teleport end-->")
}

// Teleports returns rendered fragments keyed by selector. Only the host
// application knows which selectors have real containers in its HTML shell.
func (b *Buffer) Teleports() map[string]string {
	if len(b.targets) == 0 {
		return nil
	}

	builders := make(map[string]*strings.Builder)
	var collect func([]teleportPart)
	collect = func(parts []teleportPart) {
		for _, part := range parts {
			if part.child != nil {
				collect(part.child.targets)
				continue
			}
			target := builders[part.target]
			if target == nil {
				target = new(strings.Builder)
				builders[part.target] = target
			}
			target.WriteString(part.html)
		}
	}
	collect(b.targets)

	if len(builders) == 0 {
		return nil
	}
	result := make(map[string]string, len(builders))
	for target, html := range builders {
		result[target] = html.String()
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
