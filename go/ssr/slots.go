package ssr

import "strings"

// Slot callbacks capture the parent's bindings and write synchronously.
// A short slice keeps the generated callbacks local to the render.
type Slots []Slot

type Slot struct {
	Name   string
	Render func(string)
}

func (s Slots) Has(name string) bool { return s.Get(name) != nil }

// BindSlot keeps a scoped callback typed until the outlet supplies its props.
// A missing callback must still trigger the ordinary fallback.
func BindSlot[T any](render func(string, T), props T) func(string) {
	if render == nil {
		return nil
	}
	return func(scope string) { render(scope, props) }
}

func (s Slots) Get(name string) func(string) {
	for _, slot := range s {
		if slot.Name == name {
			return slot.Render
		}
	}
	return nil
}

// While deciding whether to show a fallback, defer only leading comments.
// Forwarded outlets share the queue. Real content commits all outer markers.
type slotState struct {
	checking bool
	markers  []string
}

func (b *Buffer) Slot(content func(string), scopeID string, fallback func()) {
	b.slotMarker(FragmentStart)
	if content != nil {
		outer, start := b.checking, len(b.markers)
		b.checking = true
		if scopeID != "" {
			scopeID = " " + scopeID
		}
		content(scopeID)
		if b.checking {
			b.markers = b.markers[:start]
			b.checking = outer
		} else {
			fallback = nil
		}
	}
	if fallback != nil {
		fallback()
	}
	b.slotMarker(FragmentEnd)
}

func (b *Buffer) slotMarker(marker string) {
	if b.checking {
		b.markers = append(b.markers, marker)
	} else {
		b.WriteString(marker)
	}
}

// SlotContent marks an element or child component as present, even when
// the component itself only renders a conditional comment.
func (b *Buffer) SlotContent() {
	if !b.checking {
		return
	}
	b.checking = false
	for _, marker := range b.markers {
		b.WriteString(marker)
	}
	b.markers = b.markers[:0]
}

// SlotFragment handles a single Vue push with both markers and bindings.
func (b *Buffer) SlotFragment(render func(*Buffer)) {
	if !b.checking {
		render(b)
		return
	}
	var part Buffer
	render(&part)
	b.SlotText(part.String())
}

// SlotText takes trusted template output. An empty text push counts as
// content, whereas a fragment containing only placeholders does not.
func (b *Buffer) SlotText(s string) {
	if b.checking && commentsOnly(s) {
		b.slotMarker(s)
		return
	}
	b.SlotContent()
	b.WriteString(s)
}

func commentsOnly(s string) bool {
	if !strings.HasSuffix(s, "-->") || !strings.HasPrefix(s, "<!--") {
		return false
	}
	for strings.HasPrefix(s, "<!--") {
		_, rest, found := strings.Cut(s[4:], "-->")
		if !found {
			return false
		}
		s = strings.TrimSpace(rest)
	}
	return s == ""
}
