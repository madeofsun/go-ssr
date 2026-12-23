package ssr

import (
	"bytes"
	"encoding/json"
	"fmt"
)

// UnmarshalFresh replaces a record only after decoding succeeds. Always use
// fresh storage so missing fields, pointers and slice elements cannot carry
// over from a previous input, even for plain structs with no JSON methods.
func UnmarshalFresh[T any](data []byte, dst *T) error {
	if dst == nil {
		return fmt.Errorf("nil JSON destination")
	}

	// Only generated containers opt in to validating raw input and committing
	// atomically. An arbitrary json.Unmarshaler may assume already-valid JSON.
	if decoder, ok := any(dst).(interface{ UnmarshalFreshJSON([]byte) error }); ok {
		return decoder.UnmarshalFreshJSON(data)
	}
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		return fmt.Errorf("expected a record, got null")
	}

	var next T
	if err := json.Unmarshal(data, &next); err != nil {
		return err
	}

	*dst = next
	return nil
}

// ArrayInput exists only while decoding public JSON. A missing key leaves
// the slice nil. An explicit [] produces an empty, non-nil slice.
type ArrayInput[T any] []T

func (a *ArrayInput[T]) UnmarshalJSON(data []byte) error {
	if string(data) == "null" {
		return fmt.Errorf("expected an array, got null")
	}

	// encoding/json silently turns a null element into a zero-valued struct
	// or scalar. Only split out elements if null could follow a [ or comma.
	// Nested null properties and quoted text must remain valid.
	for rest := data; ; {
		i := bytes.Index(rest, []byte("null"))
		if i < 0 {
			break
		}

		before := bytes.TrimRight(rest[:i], " \t\r\n")
		if n := len(before); n > 0 && (before[n-1] == '[' || before[n-1] == ',') {
			var items []json.RawMessage
			if err := json.Unmarshal(data, &items); err != nil {
				return err
			}

			for j, raw := range items {
				if string(raw) == "null" {
					return fmt.Errorf("array element %d cannot be null", j)
				}
			}
			break
		}

		rest = rest[i+4:]
	}

	var next []T
	if err := json.Unmarshal(data, &next); err != nil {
		return err
	}

	*a = next
	return nil
}
