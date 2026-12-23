//go:build dashboard && !dev

package main

import (
	assets "vue-go-ssr/apps/dashboard"
	platform "vue-go-ssr/packages/platform/go"
)

var clientAssets = platform.Embedded(assets.Files)

func defaultService() string { return "http://" + portfolioAddr }
