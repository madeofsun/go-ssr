//go:build playground && dev

package main

import (
	"os"

	platform "vue-go-ssr/packages/platform/go"
)

var clientAssets = platform.Vite(os.Stdin)
