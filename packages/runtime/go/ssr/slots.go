package ssr

import "strings"

// Slot callbacks capture their owner's bindings. The outlet supplies the
// buffer for the subtree that actually renders the slot.
type Slots []Slot

type Slot struct {
	Name   string
	Render func(*Buffer, string)
}

func (s Slots) Has(name string) bool { return s.Get(name) != nil }

// BindSlot keeps a scoped callback typed until the outlet supplies its props.
// A missing callback must still trigger the ordinary fallback.
func BindSlot[T any](render func(*Buffer, string, T), props T) func(*Buffer, string) {
	if render == nil {
		return nil
	}
	return func(out *Buffer, scope string) { render(out, scope, props) }
}

func (s Slots) Get(name string) func(*Buffer, string) {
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
	element  bool
	checking bool
	markers  []string
}

func (b *Buffer) Slot(content func(*Buffer, string), scopeID string, fallback func()) {
	b.slotMarker(FragmentStart)
	if content != nil {
		outer, start := b.checking, len(b.markers)
		b.checking = true
		if scopeID != "" {
			scopeID = " " + scopeID
		}

		content(b, scopeID)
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

// NamedSlots holds dynamic outlets with a common, checked props shape.
type NamedSlots[T any] map[string]func(*Buffer, string, T)

func (s NamedSlots[T]) Has(name string) bool { return s[name] != nil }

func (s *Slots) Set(name string, render func(*Buffer, string)) {
	for i, current := range *s {
		if current.Name == name {
			(*s)[i].Render = render
			return
		}
	}
	*s = append(*s, Slot{Name: name, Render: render})
}

// Transition wrappers render the inner slot without an extra fragment.
func (b *Buffer) TransitionSlot(content func(*Buffer, string), scopeID string, fallback func()) {
	if content == nil {
		if fallback != nil {
			fallback()
		} else {
			b.SlotText(EmptyComment)
		}
		return
	}

	if scopeID != "" {
		scopeID = " " + scopeID
	}

	var part strings.Builder
	b.renderRegion(&part, slotState{}, func() { content(b, scopeID) })
	s := part.String()
	if strings.HasPrefix(s, FragmentStart) && strings.HasSuffix(s, FragmentEnd) {
		s = s[len(FragmentStart) : len(s)-len(FragmentEnd)]
		if s == "" {
			s = EmptyComment
		}
	}

	b.SlotText(s)
}

// Vue invokes the default slot of a dynamic HTML tag in VNode mode. The
// mode follows forwarded slots even when the parent compiled separately.
func (b *Buffer) ElementSlot(content func(*Buffer, string)) {
	if content == nil {
		return
	}
	previous := b.element
	b.element = true
	content(b, "")
	b.element = previous
}

func (b *Buffer) SlotShow(style Style) Attribute {
	return Attribute{Name: "style", Style: style, Omit: b.element && style == nil}
}
