package ssr

import (
	"context"
	"path"
	"strings"
)

type assetKey struct{}

func WithAssetURLs(ctx context.Context, urls map[string]string) context.Context {
	return context.WithValue(ctx, assetKey{}, urls)
}

func (b *Buffer) AssetURL(file string, preload bool) string {
	url := file
	if b.request != nil && b.request.ctx != nil {
		urls, _ := b.request.ctx.Value(assetKey{}).(map[string]string)
		if value := urls[file]; value != "" {
			url = value
		}
	}
	if preload && !strings.HasPrefix(url, "data:") {
		as := "fetch"
		switch strings.ToLower(path.Ext(file)) {
		case ".avif", ".bmp", ".gif", ".ico", ".jpeg", ".jpg", ".png", ".svg", ".webp":
			as = "image"
		case ".woff", ".woff2", ".ttf", ".otf", ".eot":
			as = "font"
		case ".mp3", ".wav", ".flac", ".ogg", ".aac":
			as = "audio"
		case ".webm", ".mp4", ".mov":
			as = "video"
		}
		b.UseHead(Head{Link: []Link{{Rel: "preload", Href: url, As: as}}})
	}
	return url
}
