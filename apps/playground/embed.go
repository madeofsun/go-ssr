//go:build playground

// Package assets embeds the playground browser bundle.
package assets

import "embed"

//go:embed dist/client
var Files embed.FS
