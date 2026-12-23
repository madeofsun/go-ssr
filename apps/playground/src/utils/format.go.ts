import { formatFixed } from '@go-ssr/runtime/format'

export const formatRating = (rating: number): string => {
  return formatFixed(rating, 1)
}
