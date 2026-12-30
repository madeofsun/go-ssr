package platform

import (
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"regexp"
	"slices"
	"strings"

	"github.com/madeofsun/go-ssr/go-forks/unhead"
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
	assetURLs              map[string]string
	raw, head, mount, tail string
	defaultTitle           string
	targets                []target
	routeLinks             map[string]string
	assetPosition          int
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
	if match := titleTag.FindStringSubmatch(head); match != nil {
		s.defaultTitle = html.UnescapeString(match[1])
	}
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

type routeAssets struct {
	Modules []string `json:"modules"`
	Styles  []string `json:"styles"`
}

var headEnd = regexp.MustCompile(`(?i)</head\s*>`)

func (s *shell) loadRouteAssets(client fs.FS) error {
	urls, err := fs.ReadFile(client, "asset-urls.json")
	if err == nil {
		if err := json.Unmarshal(urls, &s.assetURLs); err != nil {
			return fmt.Errorf("decode asset URLs: %w", err)
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	raw, err := fs.ReadFile(client, "route-assets.json")
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read route assets: %w", err)
	}

	var routes map[string]routeAssets
	if err := json.Unmarshal(raw, &routes); err != nil {
		return fmt.Errorf("decode route assets: %w", err)
	}

	for name, assets := range routes {
		var tags strings.Builder
		for _, path := range assets.Modules {
			fmt.Fprintf(&tags, `<link rel="modulepreload" crossorigin href="%s">`, html.EscapeString(path))
		}
		for _, path := range assets.Styles {
			fmt.Fprintf(&tags, `<link rel="stylesheet" href="%s">`, html.EscapeString(path))
		}
		if tags.Len() > 0 {
			if s.routeLinks == nil {
				s.routeLinks = make(map[string]string, len(routes))
			}
			s.routeLinks[name] = tags.String()
		}
	}

	if len(s.routeLinks) > 0 {
		end := headEnd.FindStringIndex(s.head)
		if end == nil {
			return errors.New("expected </head> before <!--app-state--> in Vite shell")
		}
		s.assetPosition = end[0]
	}

	return nil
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

var htmlOpening = regexp.MustCompile(`(?i)<html\b(?:[^>"']|"[^"]*"|'[^']*')*>`)
var bodyOpening = regexp.MustCompile(`(?i)<body\b(?:[^>"']|"[^"]*"|'[^']*')*>`)
var shellAttribute = regexp.MustCompile(`\s+([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?`)

// Keep shell-only attributes exactly as written. Browser parsers ignore the
// second occurrence of an attribute, so replace overlaps before rendering.
func applyAttributes(source string, opening *regexp.Regexp, attrs map[string]string) string {
	if len(attrs) == 0 {
		return source
	}
	index := opening.FindStringIndex(source)
	if index == nil {
		return source
	}
	tag := source[index[0] : index[1]-1]
	defaults := map[string]string{}
	tag = shellAttribute.ReplaceAllStringFunc(tag, func(raw string) string {
		parts := shellAttribute.FindStringSubmatch(raw)
		key := strings.ToLower(parts[1])
		if _, overrides := attrs[key]; !overrides {
			return raw
		}
		defaults[key] = html.UnescapeString(strings.Trim(parts[2], "\"'"))
		return ""
	})
	unhead.MergeAttributes(defaults, attrs)
	return source[:index[0]] + tag + unhead.Attributes(defaults) + source[index[1]-1:]
}

func (s *shell) withHead(p *Page) string {
	head := s.head
	if route := p.Out.Route; route != nil {
		if links := s.routeLinks[route.Name]; links != "" {
			head = head[:s.assetPosition] + links + head[s.assetPosition:]
		}
	}

	doc := p.Out.ResolveHeadWithTitle(s.defaultTitle)
	title, tags := doc.Title, doc.Tags
	head = applyAttributes(head, htmlOpening, doc.HTMLAttrs)
	head = applyAttributes(head, bodyOpening, doc.BodyAttrs)
	if title == nil && tags == "" {
		return head
	}
	if title != nil {
		head = titleTag.ReplaceAllString(head, "")
		tags = tags[:doc.TitleOffset] + `<title data-go-ssr-default="` + html.EscapeString(s.defaultTitle) + `">` + html.EscapeString(*title) + `</title>` + tags[doc.TitleOffset:]
	}
	if end := headEnd.FindStringIndex(head); end != nil {
		return head[:end[0]] + tags + head[end[0]:]
	}
	return head
}
