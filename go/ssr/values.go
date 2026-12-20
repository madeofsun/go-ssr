package ssr

import (
	"encoding/json"
	"math"
	"strconv"
	"strings"
)

// StringLen counts UTF-16 code units for a valid UTF-8 string.
func StringLen(s string) int {
	n := 0
	for _, r := range s {
		n++
		if r > 0xffff {
			n++
		}
	}
	return n
}

// Optional decodes an optional property on a fresh input struct.
// Optional[*T] distinguishes an absent key, explicit null, and a value.
type Optional[T any] struct {
	Present bool
	Value   T
}

func (o *Optional[T]) UnmarshalJSON(data []byte) error {
	var value T
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	*o = Optional[T]{Present: true, Value: value}
	return nil
}

// IsNull implements strict comparison to null. A missing key is undefined.
func IsNull[T any](o Optional[*T]) bool {
	return o.Present && o.Value == nil
}

// OrString implements nullish coalescing for optional nullable strings.
func OrString(o Optional[*string], fallback string) string {
	if o.Present && o.Value != nil {
		return *o.Value
	}
	return fallback
}

// Filter returns a new slice and preserves input order. The compiler only
// accepts pure predicates, so no element can be changed through its pointer.
func Filter[T any](items []T, keep func(*T) bool) []T {
	result := make([]T, 0, len(items))
	for i := range items {
		if keep(&items[i]) {
			result = append(result, items[i])
		}
	}
	return result
}

// NumberString uses the JavaScript decimal/exponent thresholds.
func NumberString(n float64) string {
	switch {
	case n == 0:
		return "0"
	case math.IsInf(n, 1):
		return "Infinity"
	case math.IsInf(n, -1):
		return "-Infinity"
	case math.Abs(n) < 1e-6 || math.Abs(n) >= 1e21:
		return strings.Replace(strconv.FormatFloat(n, 'e', -1, 64), "e-0", "e-", 1)
	default:
		return strconv.FormatFloat(n, 'f', -1, 64)
	}
}
