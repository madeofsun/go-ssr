package unhead

import (
	"bytes"
	"encoding/json"
	"html"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// Unhead filters static attributes in the compiler. These checks depend on
// live values and must run before deduplication and after keyed merges.
var controls = regexp.MustCompile(`[\x00-\x20]+`)
var entity = regexp.MustCompile(`(?i)&(colon|newline|tab);?`)

func safeURL(raw string) bool {
	decoded := entity.ReplaceAllStringFunc(raw, func(name string) string {
		switch strings.TrimSuffix(strings.ToLower(name), ";") {
		case "&colon":
			return ":"
		default:
			return ""
		}
	})
	decoded = controls.ReplaceAllString(html.UnescapeString(decoded), "")
	if value, err := url.PathUnescape(decoded); err == nil {
		decoded = value
	}
	decoded = strings.ToLower(controls.ReplaceAllString(decoded, ""))
	return !strings.HasPrefix(decoded, "javascript:") && !strings.HasPrefix(decoded, "data:") && !strings.HasPrefix(decoded, "vbscript:")
}

// JSON text can also come from a request, bypassing literal normalization.
func stripUnsafeKeys(value any) bool {
	changed := false
	switch v := value.(type) {
	case map[string]any:
		for key, child := range v {
			switch key {
			case "__proto__", "constructor", "prototype":
				delete(v, key)
				changed = true
			default:
				changed = stripUnsafeKeys(child) || changed
			}
		}
	case []any:
		for _, child := range v {
			changed = stripUnsafeKeys(child) || changed
		}
	}
	return changed
}

func (t *Tag) filter() bool {
	if !t.Safe {
		return true
	}
	switch t.Kind {
	case "link":
		rels := strings.Fields(strings.ToLower(t.value("rel")))
		if len(rels) == 0 {
			return false
		}
		for _, rel := range rels {
			switch rel {
			case "canonical", "modulepreload", "prerender", "preload", "prefetch", "dns-prefetch", "preconnect", "manifest", "pingback":
				return false
			}
		}
		t.Attrs = slices.DeleteFunc(slices.Clone(t.Attrs), func(attr Attribute) bool {
			switch attr.Name {
			case "href":
				return !safeURL(attr.Value)
			case "imagesrcset":
				for _, src := range strings.Split(attr.Value, ",") {
					if !safeURL(strings.TrimSpace(src)) {
						return true
					}
				}
			}
			return false
		})
		return t.value("href") != "" || t.value("imagesrcset") != ""
	case "script":
		if !strings.HasSuffix(t.value("type"), "json") {
			return false
		}
		var compact bytes.Buffer
		if json.Compact(&compact, []byte(t.Content)) != nil {
			return false
		}
		t.Content = compact.String()
		var value any
		if json.Unmarshal(compact.Bytes(), &value) != nil {
			return false
		}
		if stripUnsafeKeys(value) {
			clean, err := json.Marshal(value)
			if err != nil {
				return false
			}
			t.Content = string(clean)
		}
	}
	return true
}
