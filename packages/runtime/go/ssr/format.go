package ssr

import (
	"math"
	"strconv"
	"time"
)

// FormatFixed matches Number.toFixed for 0..6 decimal places. Round the
// exact binary64 magnitude, with halfway values rounded away from zero.
func FormatFixed(value, digits float64) string {
	var buf [32]byte
	return string(appendFixed(buf[:0], value, digits))
}

// Fixed writes only decimal syntax and the standard non-finite number names.
func (b *Buffer) Fixed(value, digits float64) {
	var buf [32]byte
	b.Write(appendFixed(buf[:0], value, digits))
}

func appendFixed(buf []byte, value, digits float64) []byte {
	if digits < 0 || digits > 6 || math.Trunc(digits) != digits {
		return buf
	}
	if math.IsNaN(value) || math.Abs(value) >= 1e21 {
		return append(buf, NumberString(value)...)
	}
	if value == 0 {
		value = 0 // JS drops the sign of negative zero
	}

	n := int(digits)
	buf = strconv.AppendFloat(buf, value, 'f', n, 64)
	// strconv rounds ties to even. Detect exact halfway values whose lower
	// digit was even, without rounding the input by multiplying by 10^n.
	// The omitted factor 5^n is 1 modulo 4, so it preserves this test.
	if math.Mod(math.Ldexp(math.Abs(value), n), 2) == 0.5 {
		buf[len(buf)-1]++
	}
	return buf
}

// FormatUTC accepts integral Unix milliseconds in ISO years 0001..9999.
func FormatUTC(epochMillis float64) string {
	if epochMillis < -62135596800000 || epochMillis > 253402300799999 || math.Trunc(epochMillis) != epochMillis {
		return ""
	}
	return time.UnixMilli(int64(epochMillis)).UTC().Format("2006-01-02T15:04:05.000Z")
}
