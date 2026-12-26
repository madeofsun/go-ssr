//go:build playground && !dev

package main

import (
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	assets "github.com/madeofsun/go-ssr/samples/playground"
)

var clientAssets = platform.Embedded(assets.Files)
