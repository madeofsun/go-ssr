package ssr

import (
	"encoding/json"
	"math"
	"testing"
)

func TestComputed(t *testing.T) {
	calls := 0
	read := Computed(func() *string {
		calls++
		return nil
	})
	if calls != 0 || read() != nil || read() != nil || calls != 1 {
		t.Fatal("computed must cache even a nil result and wait for its first read")
	}
}

func TestOptionalValues(t *testing.T) {
	var missing *bool
	if !Equal(missing, nil) || !Equal(Some(false), Some(false)) || Equal(Some(false), missing) {
		t.Fatal("pointer equality must distinguish missing from explicit false")
	}
	if Coalesce(Some(false), func() bool { panic("fallback was evaluated") }) {
		t.Fatal("false must survive coalescing")
	}
	if !Coalesce(missing, func() bool { return true }) {
		t.Fatal("missing fallback")
	}
}

func TestPublicScriptEscaping(t *testing.T) {
	encoded, err := json.Marshal(Some("</script>"))
	if err != nil || string(encoded) != `"\u003c/script\u003e"` {
		t.Fatalf("%s, %v", encoded, err)
	}
}

func TestNumberString(t *testing.T) {
	for _, tc := range []struct {
		number float64
		want   string
	}{
		{math.Copysign(0, -1), "0"},
		{1e-7, "1e-7"},
		{-1e-6, "-0.000001"},
		{1e20, "100000000000000000000"},
		{1e21, "1e+21"},
		{math.Inf(1), "Infinity"},
		{math.Inf(-1), "-Infinity"},
		{math.NaN(), "NaN"},
	} {
		if got := NumberString(tc.number); got != tc.want {
			t.Errorf("NumberString(%g) = %q, want %q", tc.number, got, tc.want)
		}
	}
}
