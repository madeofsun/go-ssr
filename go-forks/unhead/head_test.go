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
