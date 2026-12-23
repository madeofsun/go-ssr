//go:build playground && !dev

package main

import (
	assets "vue-go-ssr/apps/playground"
	platform "vue-go-ssr/packages/platform/go"
)

var clientAssets = platform.Embedded(assets.Files)
