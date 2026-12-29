package ssr

import (
	"math"
	"strconv"
	"strings"
	"sync"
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

// Some preserves explicit zero values when constructing optional fields.
func Some[T any](v T) *T { return &v }

// Computed caches the first read, including zero and nil results.
// Parallel slot renders can read a computed binding from the same owner.
func Computed[T any](calculate func() T) func() T {
	return sync.OnceValue(calculate)
}

func Equal[T formScalar](a, b *T) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

// Coalesce invokes the right side only for a missing pointer.
func Coalesce[T any](v *T, fallback func() T) T {
	if v != nil {
		return *v
	}
	return fallback()
}

func CoalesceOptional[T any](v *T, fallback func() *T) *T {
	if v != nil {
		return v
	}
	return fallback()
}

// Number forces binary64 arithmetic even for constant operands. Go otherwise
// evaluates constants at arbitrary precision and rejects division by zero.
func Number(v float64) float64 { return v }

// Vue interpolation displays an absent scalar as empty text.
func OptionalText[T formScalar](v *T) string {
	if v == nil {
		return ""
	}
	return Scalar(*v).text
}

// JavaScript template strings use String(value) instead.
func StringValue[T formScalar](v *T) string {
	if v == nil {
		return "undefined"
	}
	return OptionalText(v)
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

// Element distinguishes an absent destructured array element from its zero value.
func Element[T any](items []T, index int) *T {
	if index >= len(items) {
		return nil
	}
	return &items[index]
}
