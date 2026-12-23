//go:build dashboard && !dev

package main

import (
	assets "github.com/madeofsun/go-ssr/apps/dashboard"
	platform "github.com/madeofsun/go-ssr/packages/platform/go"
)

var clientAssets = platform.Embedded(assets.Files)

func defaultService() string { return "http://" + portfolioAddr }
