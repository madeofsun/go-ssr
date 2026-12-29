//go:build playground && !dev

// Package assets embeds the playground browser bundle.
package assets

import "embed"

//go:embed all:dist/client
var Files embed.FS
