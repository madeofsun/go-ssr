import { watch } from 'vue'
import { usePortfolioStore } from '../stores/portfolio.go'
import { money } from '../utils/portfolioView'

const tooltipInsetPx = 54

export const useChartTooltip = () => {
  const portfolio = usePortfolioStore()

  // The tooltip is updated directly on pointer movement. Invalidate that
  // cached value even if the pointer stays still during a refresh.
  let hovered: HTMLElement | undefined
  watch([() => portfolio.model.hidden, () => portfolio.model.trend], () => {
    if (hovered) delete hovered.dataset.value
    hovered = undefined
  })

  return function hover(event: PointerEvent) {
    const chart = (event.target as Element).closest<HTMLElement>('.plot')
    const trend = portfolio.model.trend
    if (!chart || portfolio.model.hidden || !trend) return

    const { left, width } = chart.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (event.clientX - left) / width))
    const sampleIndex = Math.round(fraction * (trend.samples.length - 1))
    const price = trend.samples[sampleIndex]!

    // Keep the label inside the plot while the cursor follows the pointer.
    const inset = tooltipInsetPx / width
    const tip = Math.min(1 - inset, Math.max(inset, fraction))
    hovered = chart
    chart.style.setProperty('--cursor', fraction * 100 + '%')
    chart.style.setProperty('--tip', tip * 100 + '%')
    chart.dataset.value = money(price)
  }
}
