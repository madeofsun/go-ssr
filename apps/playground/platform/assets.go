//go:build playground && !dev

package main

import (
	assets "github.com/madeofsun/go-ssr/apps/playground"
	platform "github.com/madeofsun/go-ssr/packages/platform/go"
)

var clientAssets = platform.Embedded(assets.Files)
