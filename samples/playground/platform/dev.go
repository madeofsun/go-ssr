//go:build playground && dev

package main

import (
	"os"

	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
)

var clientAssets = platform.Vite(os.Stdin)
