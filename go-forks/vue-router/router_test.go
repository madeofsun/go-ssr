package router

import (
	"slices"
	"testing"
)

func TestMatchAndLink(t *testing.T) {
	routes := NewTable([]Record{
		{Name: "home", Pattern: "^/$"},
		{Name: "list", Pattern: "^/([^/]+?)$", Segments: []string{":shelf"}},
		{Name: "book", Pattern: "^/([^/]+?)/books/([^/]+?)$", Segments: []string{":shelf", "books", ":id"}},
	})

	for _, path := range []string{"", "book", "/test/", "/test/Books/1", "/test/books/", "/test/books/a/b", "/%ff", "/%xz"} {
		if routes.Match(path) != nil {
			t.Errorf("unexpected match for %q", path)
		}
	}

	const path = "/test/books/a%2Fb%3F%23%25%20&+[]|%F0%9F%8C%8D"
	route := routes.Match(path)
	if route == nil || route.Name != "book" || route.Params["id"] != "a/b?#% &+[]|🌍" {
		t.Fatalf("unexpected match: %+v", route)
	}
	if href, active, exact := route.Link("book", nil); href != path || !active || !exact {
		t.Errorf("current = %q %v %v", href, active, exact)
	}
	if href, active, exact := route.Link("book", Params{"id": {"2"}}); href != "/test/books/2" || active || exact {
		t.Errorf("other = %q %v %v", href, active, exact)
	}
	if href, active, exact := route.Link("list", nil); href != "/test" || active || exact {
		t.Errorf("list = %q %v %v", href, active, exact)
	}
	if href, active, exact := routes.Match("/").Link("home", nil); href != "/" || !active || !exact {
		t.Errorf("home = %q %v %v", href, active, exact)
	}
}

func TestFolderIndexActivity(t *testing.T) {
	routes := NewTable([]Record{
		{Name: "list", Pattern: "^/([^/]+?)$", Segments: []string{":shelf"}, Index: true},
		{Name: "book", Pattern: "^/([^/]+?)/books/([^/]+?)$", Segments: []string{":shelf", "books", ":id"}},
	})

	book := routes.Match("/test/books/1")
	if href, active, exact := book.Link("list", nil); href != "/test" || !active || exact {
		t.Errorf("ancestor = %q %v %v", href, active, exact)
	}
	if _, active, exact := book.Link("list", Params{"shelf": {"other"}}); active || exact {
		t.Error("a different shelf must stay inactive")
	}
	if _, active, exact := routes.Match("/test").Link("list", nil); !active || !exact {
		t.Error("the index page itself must be exact")
	}
}

func TestOptionalParentsAndActiveLinks(t *testing.T) {
	table := NewTable([]Record{
		{Name: "docs", Pattern: "^(?:/([^/]+?))?/docs$", Segments: []string{":lang?", "docs"}},
		{
			Name:       "help",
			Pattern:    "^(?:/([^/]+?))?/docs/help(?:/([^/]+?))?$",
			Segments:   []string{":lang?", "docs", "help", ":topic?"},
			ParentKeys: 1,
			Ancestors:  []string{"docs"},
		},
	})

	bare := table.Match("/docs/help")
	if bare == nil || bare.Optional("lang") != nil || bare.Optional("topic") != nil {
		t.Fatalf("omitted params must stay absent: %+v", bare)
	}

	r := table.Match("/en/docs/help/a%2Fb")
	if r == nil || r.Optional("topic") == nil || *r.Optional("topic") != "a/b" {
		t.Fatalf("incorrect optional param: %+v", r)
	}

	for _, tc := range []struct {
		name          string
		params        Params
		path          string
		active, exact bool
	}{
		{"help", nil, "/en/docs/help", true, false},
		{"help", Params{"topic": Scalar(r.Optional("topic"))}, "/en/docs/help/a%2Fb", true, true},
		{"help", Params{"lang": nil}, "/docs/help", true, false},
		{"help", Params{"lang": {"de"}}, "/de/docs/help", false, false},
		{"docs", Params{"lang": {"en"}}, "/en/docs", true, false},
	} {
		href, active, exact := r.Link(tc.name, tc.params)
		if href != tc.path || active != tc.active || exact != tc.exact {
			t.Errorf("%s %v = %q %v %v", tc.name, tc.params, href, active, exact)
		}
	}
}

func TestCatchAllAndRepeatableParams(t *testing.T) {
	table := NewTable([]Record{
		{Name: "files", Pattern: "^/files(?:/(.*))?$", Segments: []string{"files", ":parts(.*)*"}},
		{Name: "fallback", Pattern: "^/(.*)$", Segments: []string{":path(.*)"}},
	})
	if r := table.Match("/"); r == nil || r.Optional("path") == nil || *r.Optional("path") != "" {
		t.Fatalf("a required catch-all captures the empty suffix: %+v", r)
	}
	if r := table.Match("/files"); r == nil || r.OptionalList("parts") != nil {
		t.Fatalf("optional suffix was present: %+v", r)
	}
	if r := table.Match("/a/b%2Fc"); r == nil || r.Params["path"] != "a/b/c" {
		t.Fatalf("scalar catch-all: %+v", r)
	}

	const path = "/files/a/b%2Fc/%E2%9C%93"
	r := table.Match(path)
	if r == nil || !slices.Equal(r.Lists["parts"], []string{"a", "b/c", "✓"}) {
		t.Fatalf("repeatable catch-all: %+v", r)
	}
	if href, active, exact := r.Link("files", Params{"parts": List(r.OptionalList("parts"))}); href != path || !active || !exact {
		t.Fatalf("repeatable link = %q %v %v", href, active, exact)
	}

	for _, invalid := range []string{"/a/%xx", "/files/b/%ff", "/files/%"} {
		if table.Match(invalid) != nil {
			t.Errorf("accepted malformed path %q", invalid)
		}
	}
}
