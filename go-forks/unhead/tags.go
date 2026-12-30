package unhead

import (
	"cmp"
	"html"
	"regexp"
	"slices"
	"strings"
)

// Attribute order matters when keyed entries merge.
type Attribute struct {
	Name, Value string
}

type Tag struct {
	Kind, Key, Content string
	Attrs              []Attribute
	Weight             float64
	Repeatable, Safe   bool
}

func (t Tag) value(name string) string {
	for _, attr := range t.Attrs {
		if attr.Name == name {
			return attr.Value
		}
	}
	return ""
}

func (t Tag) identity() string {
	switch t.Kind {
	case "base":
		return "base"
	case "link":
		rel := t.value("rel")
		if rel == "canonical" {
			return "canonical"
		}
		if lang := t.value("hreflang"); rel == "alternate" && lang != "" {
			return "alternate:" + lang
		}
	case "meta":
		if t.value("charset") != "" {
			return "charset"
		}
		name := cmp.Or(t.value("name"), t.value("property"), t.value("http-equiv"))
		if name != "" {
			key := "meta:" + name
			if t.Key != "" && !strings.Contains(name, ":") && !slices.Contains([]string{"viewport", "description", "keywords", "robots"}, name) {
				key += ":key:" + t.Key
			}
			return key
		}
	}
	if t.Key != "" {
		return t.Kind + ":key:" + t.Key
	}
	if id := t.value("id"); id != "" {
		return t.Kind + ":id:" + id
	}
	if t.Kind == "link" && t.value("rel") != "" && t.value("href") != "" {
		return "link:" + t.value("rel") + ":" + t.value("href")
	}
	if t.Content != "" {
		return t.Kind + ":content:" + t.Content
	}
	fields := make([]string, len(t.Attrs))
	for i, attr := range t.Attrs {
		fields[i] = attr.Name + ":" + attr.Value
	}
	slices.Sort(fields)
	return t.Kind + ":" + strings.Join(fields, ",")
}

var closingTag = regexp.MustCompile(`(?i)</(script|style|noscript)`)
var scriptStart = regexp.MustCompile(`(?i)<script[\t\n\f\r />]`)

func (t Tag) body() string {
	content := t.Content
	if t.Kind == "script" {
		kind := t.value("type")
		if strings.HasSuffix(kind, "json") || kind == "importmap" || kind == "speculationrules" {
			return strings.ReplaceAll(content, "<", `\u003C`)
		}
		// An unmatched comment and a nested script opener put the HTML parser
		// in double-escaped mode, swallowing the real closing tag.
		if reset := strings.LastIndex(content, "-->"); reset >= 0 {
			content = content[reset+3:]
		}
		if start := strings.Index(content, "<!--"); start >= 0 && scriptStart.MatchString(content[start+4:]) {
			return ""
		}
	}
	return closingTag.ReplaceAllStringFunc(t.Content, func(match string) string {
		if strings.EqualFold(match[2:], t.Kind) {
			return `<\/` + t.Kind
		}
		return match
	})
}

func (t Tag) markup() string {
	if t.Kind == "meta" && t.value("charset") == "" && t.value("content") == "" && t.value("http-equiv") == "" {
		return ""
	}
	var out strings.Builder
	out.WriteString("<" + t.Kind)
	for _, attr := range t.Attrs {
		out.WriteString(" " + attr.Name)
		preserve := strings.HasPrefix(attr.Name, "data-") || t.Kind == "meta" && attr.Name == "content" || t.Kind == "script" && (attr.Name == "type" || attr.Name == "language")
		if preserve || (attr.Value != "" && attr.Value != "true") {
			out.WriteString(`="` + html.EscapeString(attr.Value) + `"`)
		}
	}
	out.WriteByte('>')
	if t.Kind != "link" && t.Kind != "base" && t.Kind != "meta" {
		out.WriteString(t.body())
		out.WriteString("</" + t.Kind + ">")
	}
	return out.String()
}

func mergeAttrs(previous, next []Attribute) []Attribute {
	result := slices.Clone(previous)
	for _, attr := range next {
		index := slices.IndexFunc(result, func(old Attribute) bool { return old.Name == attr.Name })
		if index < 0 {
			result = append(result, attr)
		} else {
			result[index] = attr
		}
	}
	return result
}

type candidate struct {
	Tag
	identity, raw   string
	entry, position int
}

// Map insertion order determines where a replacement appears. Repeated
// metadata within an entry requires a final sort to interleave image fields.
func resolveTags(tags []candidate, titleWeight float64) (string, int) {
	compare := func(a, b candidate) int {
		if diff := cmp.Compare(a.Weight, b.Weight); diff != 0 {
			return diff
		}
		return cmp.Compare(a.position, b.position)
	}
	slices.SortFunc(tags, compare)
	groups := make(map[string][]candidate)
	order := []string{}
	repeated := false
	for _, item := range tags {
		key := item.identity
		group := groups[key]
		if len(group) == 0 {
			order = append(order, key)
		} else {
			prev := group[len(group)-1]
			if item.Key != "" && item.Key == prev.Key {
				item.Attrs = mergeAttrs(prev.Attrs, item.Attrs)
			} else if item.entry == prev.entry && item.Repeatable {
				groups[key] = append(group, item)
				repeated = true
				continue
			} else if item.Weight > prev.Weight {
				continue
			}
		}
		groups[key] = []candidate{item}
	}
	result := make([]candidate, 0, len(tags))
	for _, key := range order {
		result = append(result, groups[key]...)
	}
	if repeated {
		slices.SortFunc(result, compare)
	}
	var out strings.Builder
	offset := 0
	for _, item := range result {
		if item.raw != "" {
			out.WriteString(item.raw)
		} else if item.Kind != "" && item.filter() {
			out.WriteString(item.markup())
		}
		if item.Weight < titleWeight {
			offset = out.Len()
		}
	}
	return out.String(), offset
}
