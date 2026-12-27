package platform

import (
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"regexp"
	"slices"
	"strings"
)

// State is pre-encoded public data for root props, reusable across requests.
type State struct{ script string }

func PublicState(value any) (State, error) {
	script, err := jsonScript("state", value)
	return State{script}, err
}

func jsonScript(id string, value any) (string, error) {
	// encoding/json escapes script terminators, including those in user text.
	raw, err := json.Marshal(value)
	if err != nil {
		return "", err
	}
	return `<script type="application/json" id="` + id + `">` + string(raw) + `</script>`, nil
}

type shell struct {
	raw, head, mount, tail string
	targets                []target
}

type target struct{ selector, before string }

func parseShell(raw string) (*shell, error) {
	const stateMarker = "<!--app-state-->"
	const htmlMarker = "<!--app-html-->"

	head, rest, hasState := strings.Cut(raw, stateMarker)
	mount, tail, hasHTML := strings.Cut(rest, htmlMarker)
	if !hasState || !hasHTML || strings.Count(raw, stateMarker) != 1 || strings.Count(raw, htmlMarker) != 1 {
		return nil, errors.New("expected <!--app-state--> before <!--app-html--> in Vite shell")
	}

	s := &shell{raw: raw, head: head, mount: mount}
	for {
		before, rest, found := strings.Cut(tail, "<!--teleport:")
		if !found {
			break
		}

		selector, after, ok := strings.Cut(rest, "-->")
		if !ok || selector == "" || slices.ContainsFunc(s.targets, func(t target) bool { return t.selector == selector }) {
			return nil, errors.New("invalid Teleport marker in Vite shell")
		}

		s.targets = append(s.targets, target{selector, before})
		tail = after
	}

	s.tail = tail
	return s, nil
}

func (s *shell) write(p *Page, pluginState map[string]json.RawMessage) error {
	state := Hydration{Stores: p.Out.Pinia.State(), Queries: p.Out.QueryCache().Snapshot()}
	if p.Dehydrate != nil {
		p.Dehydrate(&state)
	}

	var stores string
	var err error
	if state.Stores != nil {
		stores, err = jsonScript("pinia-state", state.Stores)
		if err != nil {
			return errors.New("cannot prepare public state")
		}
	} else if len(pluginState) == 0 {
		// The browser needs a hydration marker even when both snapshots are empty.
		pluginState = map[string]json.RawMessage{}
	}

	var queries string
	if values := state.Queries; len(values) > 0 {
		queries, err = jsonScript("colada-state", values)
		if err != nil {
			return errors.New("cannot prepare query cache")
		}
	}

	var loaders string
	if len(p.loaders) > 0 {
		loaders, err = jsonScript("loader-state", p.loaders)
		if err != nil {
			return errors.New("cannot prepare loader dependencies")
		}
	}

	var setup string
	if values := p.Out.SetupData(); values != nil {
		setup, err = jsonScript("setup-data", values)
		if err != nil {
			return errors.New("cannot prepare setup data")
		}
	}

	var plugins string
	if len(pluginState) > 0 || state.Stores == nil {
		plugins, err = jsonScript("plugin-state", pluginState)
		if err != nil {
			return errors.New("cannot prepare plugin state")
		}
	}

	targets := p.Out.Teleports()
	var destinations strings.Builder
	for _, slot := range s.targets {
		destinations.WriteString(slot.before)
		destinations.WriteString(targets[slot.selector])
		delete(targets, slot.selector)
	}
	if len(targets) > 0 {
		return errors.New("missing Teleport destination in Vite shell")
	}

	p.w.Header().Set("Content-Type", "text/html; charset=utf-8")
	p.w.WriteHeader(p.Status)
	fmt.Fprint(p.w, s.withHead(p), p.State.script, stores, queries, loaders, setup, plugins, s.mount, p.Out.String(), destinations.String(), s.tail)
	return nil
}

var titleTag = regexp.MustCompile(`(?is)<title(?:\s[^>]*)?>(.*?)</title\s*>`)

func (s *shell) withHead(p *Page) string {
	title, tags := p.Out.HeadHTML()
	if title == nil && tags == "" {
		return s.head
	}
	head := s.head
	if title != nil {
		original := ""
		if match := titleTag.FindStringSubmatch(head); match != nil {
			original = html.UnescapeString(match[1])
			head = titleTag.ReplaceAllString(head, "")
		}
		tags = `<title data-go-ssr-default="` + html.EscapeString(original) + `">` + html.EscapeString(*title) + `</title>` + tags
	}
	return strings.Replace(head, "</head>", tags+"</head>", 1)
}
