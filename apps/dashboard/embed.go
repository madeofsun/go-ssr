//go:build dashboard

// Package assets embeds the dashboard browser bundle.
package assets

import "embed"

//go:embed dist/client
var Files embed.FS
