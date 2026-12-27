package ssr

import "testing"

func TestPluginValueRejectsMissingOrMismatchedServices(t *testing.T) {
	var out Buffer
	out.SetRequest(WithServices(t.Context(), Services{"answer": float64(42)}), nil)

	if got := PluginValue[float64](&out, "answer"); got != 42 || out.Err() != nil {
		t.Fatalf("answer = %v, error = %v", got, out.Err())
	}

	for _, key := range []string{"answer", "missing"} {
		var invalid Buffer
		invalid.SetRequest(WithServices(t.Context(), Services{"answer": float64(42)}), nil)

		PluginValue[string](&invalid, key)
		if invalid.Err() == nil {
			t.Errorf("expected a render error for %s", key)
		}
	}
}
