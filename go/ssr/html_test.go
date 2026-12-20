package ssr

import "testing"

func TestBindings(t *testing.T) {
	var out Buffer
	out.Attr("title", "")
	out.Attr("data-id", `"'&<🌍>`)
	out.BoolAttr("disabled", false)
	out.BoolAttr("checked", true)
	out.Text("A & B")
	const want = ` title="" data-id="&quot;&#39;&amp;&lt;🌍&gt;" checkedA &amp; B`
	if out.String() != want {
		t.Errorf("got %q, want %q", out.String(), want)
	}
}

func TestStringLen(t *testing.T) {
	for s, want := range map[string]int{"": 0, "abc": 3, "é": 1, "e\u0301": 2, "🌍": 2, "A🌍B": 4} {
		if got := StringLen(s); got != want {
			t.Errorf("StringLen(%q) = %d, want %d", s, got, want)
		}
	}
}
