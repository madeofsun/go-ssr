import { formatFixed } from '@vue-go/runtime/format'

export function formatRating(rating: number): string {
  return formatFixed(rating, 1)
}
