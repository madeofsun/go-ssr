package ssr

import (
	"html"
	"strings"
)

type Head struct {
	Title *string
	Meta  []Meta
	Link  []Link
}

type Meta struct{ Name, Property, Content string }
type Link struct{ Rel, Href string }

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

// HeadHTML resolves duplicate entries in template order. The shell owns the default title.
func (b *Buffer) HeadHTML() (*string, string) {
	var title *string
	var tags []string
	indices := map[string]int{}
	put := func(key, tag string) {
		if index, exists := indices[key]; exists {
			tags[index] = tag
			return
		}
		indices[key] = len(tags)
		tags = append(tags, tag)
	}

	b.visitHead(func(h Head) {
		if h.Title != nil {
			title = h.Title
		}
		for _, meta := range h.Meta {
			attr, value := "name", meta.Name
			if meta.Property != "" {
				attr, value = "property", meta.Property
			}
			put(attr+":"+value, `<meta data-go-ssr `+attr+`="`+html.EscapeString(value)+`" content="`+html.EscapeString(meta.Content)+`">`)
		}
		for _, link := range h.Link {
			key := "link:" + link.Rel
			if link.Rel != "canonical" {
				key += ":" + link.Href
			}
			put(key, `<link data-go-ssr rel="`+html.EscapeString(link.Rel)+`" href="`+html.EscapeString(link.Href)+`">`)
		}
	})
	return title, strings.Join(tags, "")
}
