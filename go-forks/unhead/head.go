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
	FormatTitle          func(*string) string
	HTMLAttrs, BodyAttrs map[string]string
	Tags                 []Tag
	Meta                 []Meta
	Link                 []Link
}

type Meta struct {
	Name, Property, HTTPEquiv, Content string
	Charset, Media                     *string
	Repeatable, ScalarSEO              bool
}

func (meta Meta) tag() (key, tag string) {
	if meta.Charset != nil {
		if *meta.Charset == "" || *meta.Charset == "true" {
			return "charset", "<meta charset>"
		}
		return "charset", `<meta charset="` + html.EscapeString(*meta.Charset) + `">`
	}

	attr, value := "name", meta.Name
	if meta.Property != "" {
		attr, value = "property", meta.Property
	} else if meta.HTTPEquiv != "" {
		attr, value = "http-equiv", meta.HTTPEquiv
	}

	// Unhead normalizes scalar SEO fields as attributes before expanding
	// structured fields. Empty image fields disappear while zero is valid.
	key = "meta:" + value
	if !meta.ScalarSEO && meta.Content == "" && meta.HTTPEquiv == "" {
		return key, ""
	}
	tag = `<meta ` + attr + `="` + html.EscapeString(value) + `" content`
	if !meta.ScalarSEO || (meta.Content != "" && meta.Content != "true") {
		tag += `="` + html.EscapeString(meta.Content) + `"`
	}
	if meta.Media != nil {
		tag += ` media="` + html.EscapeString(*meta.Media) + `"`
	}
	return key, tag + ">"
}

type Link struct{ Rel, Href, As string }

type Document struct {
	Title                *string
	Tags                 string
	TitleOffset          int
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
	var title, template *string
	var formatTitle func(*string) string
	htmlAttrs, bodyAttrs := map[string]string{}, map[string]string{}

	var tags []candidate
	entry := 0
	visit(func(h Entry) {
		entry++
		for _, tag := range h.Tags {
			if !tag.filter() {
				continue
			}
			tags = append(tags, candidate{Tag: tag, identity: tag.identity(), entry: entry, position: len(tags)})
		}
		MergeAttributes(htmlAttrs, h.HTMLAttrs)
		MergeAttributes(bodyAttrs, h.BodyAttrs)
		if h.TitleTemplate != nil || h.FormatTitle != nil {
			template, formatTitle = h.TitleTemplate, h.FormatTitle
		}
		if h.Title != nil {
			title = h.Title
		}
		for _, meta := range h.Meta {
			key, markup := meta.tag()
			weight := 100.0
			switch {
			case meta.HTTPEquiv == "content-security-policy":
				weight = -30
			case meta.Charset != nil:
				weight = -20
			case meta.Name == "viewport":
				weight = -15
			}
			tags = append(tags, candidate{Tag: Tag{Weight: weight, Repeatable: meta.Repeatable || meta.Property == "og:image" || strings.HasPrefix(meta.Property, "og:image:")}, identity: key, raw: markup, entry: entry, position: len(tags)})
		}
		for _, link := range h.Link {
			tag := Tag{Kind: "link", Weight: 100, Attrs: []Attribute{{"rel", link.Rel}, {"href", link.Href}}}
			if link.Rel == "preload" {
				tag.Weight = 70
			}
			if link.As != "" {
				tag.Attrs = append(tag.Attrs, Attribute{"as", link.As})
				if link.As == "font" || link.As == "fetch" {
					tag.Attrs = append(tag.Attrs, Attribute{"crossorigin", ""})
				}
			}
			tags = append(tags, candidate{Tag: tag, identity: tag.identity(), entry: entry, position: len(tags)})
		}
	})
	titleWeight := 10.0
	if title == nil {
		titleWeight = 100
	}
	if formatTitle != nil {
		formatted := formatTitle(title)
		template = &formatted
	}
	if template != nil && *template != "" {
		value := ""
		if title != nil {
			value = *title
		}
		resolved := strings.Replace(*template, "%s", value, 1)
		title = &resolved
	}

	markup, offset := resolveTags(tags, titleWeight)
	return Document{Title: title, Tags: markup, TitleOffset: offset, HTMLAttrs: htmlAttrs, BodyAttrs: bodyAttrs}
}
