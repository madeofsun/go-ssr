import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { formatNumber, formatFixed, formatUTC } from '@go-ssr/runtime/format'

test('paired Go and JS formatters agree on ties, decimal thresholds and UTC limits', t => {
  const values = [
    0,
    -0,
    -0.001,
    0.1 + 0.2,
    1.005,
    -2.55,
    Number.MIN_VALUE,
    Number.MAX_VALUE,
    1e-7,
    1e-6,
    1e20,
    1e21,
    Infinity,
    -Infinity,
    NaN,
    -62135596800001,
    -62135596800000,
    -1,
    1709164800001,
    253402300799999,
    253402300800000,
  ]

  // Exact binary halfway values, including both parities of the last retained digit.
  for (let digits = 0; digits <= 6; digits++) {
    for (let i = -15; i < 16; i++) values.push((i + 0.5) / 2 ** digits)
  }

  const dir = mkdtempSync(join(tmpdir(), 'vue-format-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'main.go')
  writeFileSync(
    file,
    `package main
    import ("encoding/json"; "os"; "strconv"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr")
    func main() {
      var values []string
      if err := json.NewDecoder(os.Stdin).Decode(&values); err != nil { panic(err) }
      var results [][]string
      for _, raw := range values {
        n, err := strconv.ParseFloat(raw, 64)
        if err != nil { panic(err) }
        row := []string{ssr.NumberString(n), ssr.FormatUTC(n)}
        for _, d := range []float64{-1, 0, 1, 2, 3, 4, 5, 6, 7, 1.5} {
          row = append(row, ssr.FormatFixed(n,d))
        }
        results = append(results,row)
      }
      if err := json.NewEncoder(os.Stdout).Encode(results); err != nil { panic(err) }
    }`,
  )
  const results = JSON.parse(
    execFileSync('go', ['run', file], {
      input: JSON.stringify(values.map(n => (Object.is(n, -0) ? '-0' : String(n)))),
      env: { ...process.env, TZ: 'Pacific/Honolulu' },
      encoding: 'utf8',
    }),
  )

  for (const [i, n] of values.entries()) {
    assert.deepEqual(
      results[i],
      [formatNumber(n), formatUTC(n), ...[-1, 0, 1, 2, 3, 4, 5, 6, 7, 1.5].map(d => formatFixed(n, d))],
      String(n),
    )
  }
})
