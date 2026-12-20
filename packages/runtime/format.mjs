// The same contract is implemented by go/ssr/format.go. Never consult the
// host locale, local timezone or wall clock during a shared render.
export function formatNumber(value) {
  return String(value)
}

export function formatFixed(value, digits) {
  if (!Number.isInteger(digits) || digits < 0 || digits > 6) return ''
  return value.toFixed(digits)
}

export function formatUTC(epochMillis) {
  if (!Number.isInteger(epochMillis) || epochMillis < -62135596800000 || epochMillis > 253402300799999) return ''
  return new Date(epochMillis).toISOString()
}
