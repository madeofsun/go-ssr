//go:build !dev

package main

import (
	"embed"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
)

//go:embed all:dist/client
var files embed.FS

var client = platform.Embedded(files)
