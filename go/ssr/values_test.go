package ssr

import (
	"math"
	"testing"
)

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
