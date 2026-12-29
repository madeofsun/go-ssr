// Package unhead resolves the subset of Unhead entries emitted by shared components.
package unhead

import (
	"html"
	"maps"
	"slices"
	"strings"
)

type Entry struct {
	Title, TitleTemplate *string
	HTMLAttrs, BodyAttrs map[string]string
	Meta                 []Meta
	Link                 []Link
}

type Meta struct{ Name, Property, Content string }
type Link struct{ Rel, Href, As string }

type Document struct {
	Title                *string
	Tags                 string
	HTMLAttrs, BodyAttrs map[string]string
}

func Attributes(entries map[string]string) string {
	var result strings.Builder
	for _, key := range slices.Sorted(maps.Keys(entries)) {
		result.WriteString(" " + key + `="` + html.EscapeString(entries[key]) + `"`)
	}
	return result.String()
}

func MergeAttributes(target, source map[string]string) {
	for name, value := range source {
		if name == "class" && target[name] != "" {
			words := strings.Fields(target[name])
			for _, word := range strings.Fields(value) {
				if !slices.Contains(words, word) {
					words = append(words, word)
				}
			}
			value = strings.Join(words, " ")
		}
		target[name] = value
	}
}

func Resolve(visit func(func(Entry))) Document {
	var template *string
	htmlAttrs, bodyAttrs := map[string]string{}, map[string]string{}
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

	visit(func(h Entry) {
		MergeAttributes(htmlAttrs, h.HTMLAttrs)
		MergeAttributes(bodyAttrs, h.BodyAttrs)
		if h.TitleTemplate != nil {
			template = h.TitleTemplate
		}
		// Multiple Open Graph images from one entry form an ordered group.
		groups := map[string]string{}
		if h.Title != nil {
			title = h.Title
		}
		for _, meta := range h.Meta {
			attr, value := "name", meta.Name
			if meta.Property != "" {
				attr, value = "property", meta.Property
			}
			key := attr + ":" + value
			tag := `<meta ` + attr + `="` + html.EscapeString(value) + `" content="` + html.EscapeString(meta.Content) + `">`
			if attr == "property" && strings.HasPrefix(value, "og:") {
				groups[key] += tag
				tag = groups[key]
			}
			put(key, tag)
		}
		for _, link := range h.Link {
			key := "link:" + link.Rel
			if link.Rel != "canonical" {
				key += ":" + link.Href
			}
			extra := ""
			if link.As != "" {
				extra = ` as="` + html.EscapeString(link.As) + `"`
				if link.As == "font" || link.As == "fetch" {
					extra += " crossorigin"
				}
			}
			put(key, `<link rel="`+html.EscapeString(link.Rel)+`" href="`+html.EscapeString(link.Href)+`"`+extra+`>`)
		}
	})
	if template != nil {
		value := ""
		if title != nil {
			value = *title
		}
		resolved := strings.ReplaceAll(*template, "%s", value)
		title = &resolved
	}
	return Document{title, strings.Join(tags, ""), htmlAttrs, bodyAttrs}
}
