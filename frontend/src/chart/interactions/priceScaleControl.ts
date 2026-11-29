import type { IChartApi } from 'lightweight-charts'

interface Options {
  priceScaleId?: string
  zoomStep?: number
  isFreePan?: () => boolean
}

export function attachPriceScaleControl(
  chart: IChartApi,
  container: HTMLElement,
  options: Options = {},
): () => void {
  const id = options.priceScaleId ?? 'right'
  const step = options.zoomStep ?? 1.12
  const ps = () => chart.priceScale(id)

  const paneHeight = () =>
    Math.max(1, container.getBoundingClientRect().height - chart.timeScale().height())

  function overAxis(cx: number, cy: number): boolean {
    const rect = container.getBoundingClientRect()
    const width = ps().width() + 6
    const inPaneY = cy >= rect.top && cy <= rect.bottom - chart.timeScale().height()
    return inPaneY && cx >= rect.right - width && cx <= rect.right
  }

  function zoomY(clientY: number, deltaY: number): void {
    const range = ps().getVisibleRange()
    if (!range) return

    const rect = container.getBoundingClientRect()
    const fraction = Math.min(
      1,
      Math.max(0, (clientY - rect.top) / paneHeight()),
    )
    const anchor = range.to - fraction * (range.to - range.from)
    const scale = deltaY > 0 ? step : 1 / step
    const from = anchor + (range.from - anchor) * scale
    const to = anchor + (range.to - anchor) * scale

    if (to > from) {
      ps().setVisibleRange({ from, to })
    }
  }

  function onWheel(event: WheelEvent): void {
    if (!overAxis(event.clientX, event.clientY)) return

    event.preventDefault()
    event.stopPropagation()
    zoomY(event.clientY, event.deltaY)
  }

  // Free Y-pan is only started by a background pointer gesture.
  // DrawingManager handles pointerdown on the chart element in capture phase
  // and stops propagation when a drawing/tool is being interacted with.
  // Listening on the parent in bubble phase lets drawing drags pass through
  // to DrawingManager without also shifting the chart's price range.
  const eventHost = container.parentElement ?? container

  let dragging = false
  let activePointerId: number | null = null
  let startY = 0
  let startRange: { from: number; to: number } | null = null

  function onPointerDown(event: PointerEvent): void {
    if (
      event.pointerType !== 'mouse' ||
      event.button !== 0 ||
      !(event.target instanceof Node) ||
      !container.contains(event.target) ||
      overAxis(event.clientX, event.clientY)
    ) {
      return
    }

    const allow =
      (options.isFreePan?.() ?? false) ||
      ps().options().autoScale === false ||
      event.shiftKey

    if (!allow) return

    const range = ps().getVisibleRange()
    if (!range) return

    dragging = true
    activePointerId = event.pointerId
    startY = event.clientY
    startRange = { from: range.from, to: range.to }
  }

  function onPointerMove(event: PointerEvent): void {
    if (
      !dragging ||
      !startRange ||
      event.pointerId !== activePointerId
    ) {
      return
    }

    const deltaY = event.clientY - startY
    const pricePerPixel = (startRange.to - startRange.from) / paneHeight()
    const delta = deltaY * pricePerPixel

    ps().setVisibleRange({
      from: startRange.from + delta,
      to: startRange.to + delta,
    })
  }

  function stopDragging(event?: PointerEvent): void {
    if (
      event &&
      activePointerId !== null &&
      event.pointerId !== activePointerId
    ) {
      return
    }

    dragging = false
    activePointerId = null
    startRange = null
  }

  container.addEventListener('wheel', onWheel, {
    passive: false,
    capture: true,
  })

  // Important: bubble phase on the wrapper, not capture phase on the chart.
  // DrawingManager can stop events for drawing selection and drag gestures.
  const onBlur = () => stopDragging()

  eventHost.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopDragging)
  window.addEventListener('pointercancel', stopDragging)
  window.addEventListener('blur', onBlur)

  return () => {
    container.removeEventListener('wheel', onWheel, {
      capture: true,
    } as EventListenerOptions)
    eventHost.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', stopDragging)
    window.removeEventListener('pointercancel', stopDragging)
    window.removeEventListener('blur', onBlur)
  }
}
