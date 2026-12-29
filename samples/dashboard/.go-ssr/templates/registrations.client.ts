export { default as errorPage } from '../../src/Error.go.vue'
import entry1 from "../../src/plugins/account"
import entry2 from "../../src/plugins/credentials.client"
import entry3 from "../../src/plugins/trades.client"
export const plugins = {"account.ts": entry1, "credentials.client.ts": entry2, "trades.client.ts": entry3}
export const middleware = {}
