# go-ssr samples

These demo projects show how to use [go-ssr](../README.md) in a Vue application.
To add server-side rendering to your own project, follow the [integration guide](../docs/platform/integration.md).

Run the commands below from the repository root with Node 26 and Go 1.26 or later.
Install the workspace dependencies once.

```sh
npx pnpm@10.18.3 install --frozen-lockfile
```

## Playground

```sh
npm run dev:playground
```

Open the URL Vite prints. Click **Log 2 minutes**, then edit the label in
[Counter.go.vue](playground/src/components/Counter.go.vue). Vue preserves the count
during the template update. Reload the page to see the new label rendered by Go.
[Compare the Go and Node previews](../docs/samples/running.md#tests-and-production-preview).

## Dashboard

```sh
npm run dev:dashboard
```

Open **Overview** and check the terminal for the two parallel data requests.
Change the chart range to see Vue fetch a new series after hydration.

The [portfolio service](portfolio-service) supplies sample data. The dev server
starts an in-memory API if the service is offline. See the [dashboard guide](../docs/samples/dashboard.md)
to run the frontend and API as separate Go binaries.
