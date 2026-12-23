// The same contract is implemented by packages/runtime/go/ssr/format.go. Never consult the
// host locale, local timezone or wall clock during a shared render.
export const formatNumber = (value: number) => {
  return String(value)
}

export const formatFixed = (value: number, digits: number) => {
  if (!Number.isInteger(digits) || digits < 0 || digits > 6) return ''
  return value.toFixed(digits)
}

export const formatUTC = (epochMillis: number) => {
  if (!Number.isInteger(epochMillis) || epochMillis < -62135596800000 || epochMillis > 253402300799999) return ''
  return new Date(epochMillis).toISOString()
}
