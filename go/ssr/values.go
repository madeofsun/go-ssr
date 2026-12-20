package ssr

import "encoding/json"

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
