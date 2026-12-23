//go:build playground && !dev

package main

import (
	"io/fs"
	"net/http"

	assets "vue-go-ssr/apps/playground"
	static "vue-go-ssr/go/assets"
)

const logRequests = false

func clientAssets() ([]byte, http.Handler, error) {
	client, err := fs.Sub(assets.Files, "dist/client")
	if err != nil {
		return nil, nil, err
	}
	shell, err := fs.ReadFile(client, "index.html")
	if err != nil {
		return nil, nil, err
	}

	bundles, err := static.New(client)
	return shell, bundles, err
}
