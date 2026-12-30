package ssr

import (
	"bytes"
	"encoding/json"
	"github.com/madeofsun/go-ssr/go-forks/unhead"
)

func HeadJSON(value any) string {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(value); err != nil {
		return "null"
	}
	return string(bytes.TrimSuffix(b.Bytes(), []byte("\n")))
}

type Head = unhead.Entry
type HeadTag = unhead.Tag
type HeadAttr = unhead.Attribute
type Meta = unhead.Meta
type Link = unhead.Link

type headPart struct {
	value Head
	child *Buffer
}

func (b *Buffer) UseHead(value Head) {
	b.head = append(b.head, headPart{value: value})
}

func (b *Buffer) visitHead(visit func(Head)) {
	for _, part := range b.head {
		if part.child != nil {
			part.child.visitHead(visit)
		} else {
			visit(part.value)
		}
	}
}

func (b *Buffer) ResolveHead() unhead.Document {
	return unhead.Resolve(b.visitHead)
}

// ResolveHeadWithTitle seeds the shell title before component entries.
// Leave the original HTML intact when no entry overrides or formats it.
func (b *Buffer) ResolveHeadWithTitle(title string) unhead.Document {
	if title == "" {
		return b.ResolveHead()
	}
	doc := unhead.Resolve(func(visit func(Head)) {
		visit(Head{Title: &title})
		b.visitHead(visit)
	})
	if doc.Title == &title {
		doc.Title = nil
	}
	return doc
}

func (b *Buffer) HeadHTML() (*string, string) {
	doc := b.ResolveHead()
	return doc.Title, doc.Tags
}
