package ssr

import "testing"

func TestFormComparisons(t *testing.T) {
	if !Scalar(0).Matches("0") || Scalar(0).IncludeChecked() {
		t.Fatal("numeric zero should match its text without checking a checkbox")
	}
	if !Scalar("").IncludeChecked() || Scalar("").Checked("other") {
		t.Fatal("empty text differs between static and dynamic checkbox helpers")
	}
	if !Contains([]float64{1.5, 2}, "1.5") || Contains([]bool{false}, "0") {
		t.Fatal("option comparison must use Vue scalar strings")
	}
	if Choices([]string{}).Matches("") {
		t.Fatal("an empty selection must not match an empty option")
	}
}

func TestModelAfterFallthrough(t *testing.T) {
	attrs := Attrs{{Name: "type", Value: "radio"}, {Name: "value", Value: "1"}}
	var out Buffer
	out.Attrs(ModelAttrs(attrs, Scalar(1)))
	out.Attrs(ModelAttrs(attrs, Scalar(2)))
	out.DynamicModel("text", Scalar(""), "")
	const want = ` type="radio" value="1" checked type="radio" value="1" value=""`
	if out.String() != want {
		t.Fatalf("got %q, want %q", out.String(), want)
	}
}

func TestRootScopeMatchesMergedAttributes(t *testing.T) {
	for _, ids := range []Scope{
		{Owner: "data-v-owner"},
		{Slotted: " data-v-slot-s"},
		{Owner: "data-v-owner", Slotted: " data-v-slot-s data-v-inner-s"},
	} {
		for _, attrs := range []Attrs{nil, {{Name: "data-id", Value: "item"}}, {{Name: "data-v-owner", Value: "old"}}} {
			var direct, merged Buffer
			direct.RootAttrs(attrs, ids)
			merged.Attrs(ids.Apply(attrs))
			if direct.String() != merged.String() {
				t.Fatalf("direct %q, merged %q", direct.String(), merged.String())
			}
		}
	}
}
