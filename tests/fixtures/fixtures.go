//go:build playground

// Package fixtures embeds the same public inputs used in the Vue comparisons.
package fixtures

import "embed"

//go:embed *.json
var Files embed.FS
