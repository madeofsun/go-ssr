package unhead

import "testing"

func TestResolveReplacesWholeMetaGroupsAndMergesClasses(t *testing.T) {
	title, pattern := "Hello", "%s - title"
	images := []Meta{{Property: "og:image", Content: "one"}, {Property: "og:image", Content: "two"}}
	first := Entry{Title: &title, TitleTemplate: &pattern, Meta: images, HTMLAttrs: map[string]string{"class": "A", "lang": "en"}}
	doc := Resolve(func(push func(Entry)) { push(first) })
	if *doc.Title != "Hello - title" || doc.Tags != `<meta property="og:image" content="one"><meta property="og:image" content="two">` {
		t.Fatal(doc)
	}

	doc = Resolve(func(push func(Entry)) {
		push(first)
		push(Entry{Meta: []Meta{{Property: "og:image", Content: "new&image"}}, HTMLAttrs: map[string]string{"class": "B", "lang": "fr"}})
	})
	if doc.Tags != `<meta property="og:image" content="new&amp;image">` || Attributes(doc.HTMLAttrs) != ` class="A B" lang="fr"` {
		t.Fatal(doc)
	}
}

func TestResolveKeepsOriginalPositionWhenReplacingASingleTag(t *testing.T) {
	doc := Resolve(func(push func(Entry)) {
		push(Entry{Meta: []Meta{{Property: "og:title", Content: "Old"}, {Name: "description", Content: "News"}}})
		push(Entry{Meta: []Meta{{Property: "og:title", Content: "Latest"}}})
	})

	if doc.Tags != `<meta property="og:title" content="Latest"><meta name="description" content="News">` {
		t.Fatal(doc.Tags)
	}
}

func TestResolveKeepsReplacementImageFieldsTogether(t *testing.T) {
	doc := Resolve(func(push func(Entry)) {
		push(Entry{Meta: []Meta{
			{Property: "og:image", Content: "old"},
			{Property: "og:image:alt", Content: "Old"},
			{Name: "description", Content: "News"},
		}})
		push(Entry{Meta: []Meta{
			{Property: "og:image", Content: "one"},
			{Property: "og:image:alt", Content: "First"},
			{Property: "og:image", Content: "two"},
			{Property: "og:image:alt", Content: "Second"},
		}})
	})

	want := `<meta name="description" content="News">` +
		`<meta property="og:image" content="one"><meta property="og:image:alt" content="First">` +
		`<meta property="og:image" content="two"><meta property="og:image:alt" content="Second">`
	if doc.Tags != want {
		t.Fatal(doc.Tags)
	}
}

func TestResolveEscapesMetaAttributes(t *testing.T) {
	charset, media := `utf"8`, `(width < 10px) "quoted"`
	doc := Resolve(func(push func(Entry)) {
		push(Entry{Meta: []Meta{
			{Charset: &charset},
			{HTTPEquiv: "refresh", Content: "1;url=/a?b&c"},
			{Name: "theme-color", Content: "red", Media: &media},
		}})
	})

	want := `<meta charset="utf&#34;8"><meta http-equiv="refresh" content="1;url=/a?b&amp;c">` +
		`<meta name="theme-color" content="red" media="(width &lt; 10px) &#34;quoted&#34;">`
	if doc.Tags != want {
		t.Fatal(doc.Tags)
	}
}

func TestSafeRequestValuesAndRawTextTermination(t *testing.T) {
	for _, raw := range []string{"javascript:alert(1)", "java&#x09;script&colon;alert(1)", "d%61ta:text/html,test", "VBSCRIPT:test"} {
		tag := Tag{Kind: "link", Safe: true, Attrs: []Attribute{{"href", raw}, {"rel", "icon"}}}
		if tag.filter() {
			t.Fatal(raw)
		}
	}
	tag := Tag{Kind: "script", Safe: true, Attrs: []Attribute{{"type", "application/ld+json"}}, Content: `{"nested":[{"__proto__":0,"x":1}]}`}
	if !tag.filter() || tag.Content != `{"nested":[{"x":1}]}` {
		t.Fatal(tag)
	}
	for _, kind := range []string{"script", "noscript", "style"} {
		tag := Tag{Kind: kind, Content: "</" + kind + "><img>"}
		if tag.body() != `<\/`+kind+"><img>" {
			t.Fatal(tag)
		}
	}
}
