//go:build dashboard && !dev

package main

import (
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	assets "github.com/madeofsun/go-ssr/samples/dashboard"
)

var clientAssets = platform.Embedded(assets.Files)

func defaultService() string { return "http://" + portfolioAddr }
