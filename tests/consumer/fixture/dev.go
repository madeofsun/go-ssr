//go:build dev

package main

import (
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	"os"
)

var client = platform.Vite(os.Stdin)
