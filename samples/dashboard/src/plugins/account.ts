import { definePlugin } from '@go-ssr/platform-vue'

type Account = {
  accountName: string
  accountInitials: string
  privateWatchlist: boolean
}

export default definePlugin({
  setup(ctx) {
    const account = ctx.read<Account>('dashboard:account')
    const accountName: string = account?.accountName ?? 'Jamie Davis'
    const accountInitials: string = account?.accountInitials ?? 'JD'
    const privateWatchlist: boolean = account?.privateWatchlist ?? false
    const profile = { accountInitials, accountName, privateWatchlist }
    if (ctx.ssr) ctx.publish('dashboard:account', profile)
    return { provide: profile }
  },
})
