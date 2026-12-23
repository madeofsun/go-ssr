package ssr

import "testing"

func TestMergeAttrsKeepsInputsReusable(t *testing.T) {
	local := Attrs{
		{Name: "id", Value: "local"},
		{Name: "class", Value: "card"},
		{Name: "style", Style: ParseStyle("color:red; padding: 1px")},
	}

	incoming := Attrs{
		{Name: "style", Style: Style{{Name: "color", Value: "blue"}, {Name: "fontSize", Value: "12px"}}},
		{Name: "class", Value: "outer"},
		{Name: "id", Omit: true},
		{Name: "title", Value: "<&>"},
	}

	var out Buffer
	out.Attrs(MergeAttrs(local, incoming))
	const want = ` class="card outer" style="color:blue;padding:1px;font-size:12px;" title="&lt;&amp;&gt;"`
	if out.String() != want {
		t.Fatalf("got %q, want %q", out.String(), want)
	}
	if local[0].Omit || local[1].Value != "card" || local[2].Style.String() != "color:red;padding:1px;" ||
		incoming[1].Value != "outer" || incoming[0].Style.String() != "color:blue;font-size:12px;" {
		t.Fatal("merge changed the attributes passed to another outlet")
	}
}

func TestParseStyle(t *testing.T) {
	style := ParseStyle("color:red; /* disabled:yes; */ background:url(data:image/png;base64,abc); --userColor: green; color:blue")
	const want = "color:blue;background:url(data:image/png;base64,abc);--userColor:green;"
	if got := style.String(); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}
