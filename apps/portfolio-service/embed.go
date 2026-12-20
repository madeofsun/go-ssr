//go:build portfolio

// Package assets embeds the sample service's generated dataset.
package assets

import _ "embed"

//go:embed dist/data.json
var Dataset []byte
