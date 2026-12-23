import { formatFixed } from '@go-ssr/runtime/format'

export function formatRating(rating: number): string {
  return formatFixed(rating, 1)
}
