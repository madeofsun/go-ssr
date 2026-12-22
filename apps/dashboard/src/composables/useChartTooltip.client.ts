import { watch } from 'vue'
import { usePortfolioStore } from '../stores/portfolio.go'
import { money } from '../utils/portfolioView'

export function useChartTooltip() {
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
    if (!chart || portfolio.model.hidden) return
    const rect = chart.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    const data = portfolio.model.trend
    if (!data) return
    hovered = chart
    const price = data.samples[Math.round(fraction * (data.samples.length - 1))]!
    chart.style.setProperty('--cursor', fraction * 100 + '%')
    chart.style.setProperty(
      '--tip',
      Math.min(1 - 54 / rect.width, Math.max(54 / rect.width, fraction)) * 100 + '%',
    )
    chart.dataset.value = money(price)
  }
}
