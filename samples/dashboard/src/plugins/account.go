package plugins

import (
	"context"
	"strings"

	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
)

type ownerKey struct{}

func WithOwner(ctx context.Context, name string) context.Context {
	return context.WithValue(ctx, ownerKey{}, name)
}

func Owner(ctx context.Context) string {
	name, _ := ctx.Value(ownerKey{}).(string)
	return name
}

func Account(ctx context.Context) platform.Services {
	owner := Owner(ctx)
	if owner == "" {
		return platform.Services{"accountName": "Jamie Davis", "accountInitials": "JD", "privateWatchlist": false}
	}
	initials := []rune(strings.ToUpper(owner))
	return platform.Services{"accountName": owner, "accountInitials": string(initials[:min(len(initials), 2)]), "privateWatchlist": true}
}

var PluginAccount = platform.Plugin{
	Setup: func(ctx *platform.PluginContext) (platform.Services, error) {
		account := Account(ctx)
		return account, ctx.Publish("dashboard:account", account)
	},
}
