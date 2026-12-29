package ssr

import "github.com/madeofsun/go-ssr/go-forks/unhead"

type Head = unhead.Entry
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

func (b *Buffer) HeadHTML() (*string, string) {
	doc := b.ResolveHead()
	return doc.Title, doc.Tags
}
