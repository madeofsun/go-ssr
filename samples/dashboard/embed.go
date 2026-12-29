//go:build dashboard && !dev

// Package assets embeds the dashboard browser bundle.
package assets

import "embed"

//go:embed all:dist/client
var Files embed.FS
