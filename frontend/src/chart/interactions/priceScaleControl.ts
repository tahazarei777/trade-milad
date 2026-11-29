import type { IChartApi } from 'lightweight-charts'

interface Options {
  priceScaleId?: string
  zoomStep?: number
  isFreePan?: () => boolean
}

type LogicalRange = { from: number; to: number }
type PriceRange = { from: number; to: number }

export function attachPriceScaleControl(
  chart: IChartApi,
  container: HTMLElement,
  options: Options = {},
): () => void {
  const priceScaleId = options.priceScaleId ?? 'right'
  const zoomStep = options.zoomStep ?? 1.12
  const priceScale = () => chart.priceScale(priceScaleId)
  const timeScale = () => chart.timeScale()

  const paneHeight = () =>
    Math.max(1, container.getBoundingClientRect().height - timeScale().height())

  function isOverPriceAxis(clientX: number, clientY: number): boolean {
    const rect = container.getBoundingClientRect()
    const axisWidth = priceScale().width() + 6
    const paneBottom = rect.bottom - timeScale().height()

    return (
      clientY >= rect.top &&
      clientY <= paneBottom &&
      clientX >= rect.right - axisWidth &&
      clientX <= rect.right
    )
  }

  function zoomPriceScale(clientY: number, deltaY: number): void {
    const range = priceScale().getVisibleRange()
    if (!range) return

    const rect = container.getBoundingClientRect()
    const fraction = Math.min(
      1,
      Math.max(0, (clientY - rect.top) / paneHeight()),
    )
    const anchor = range.to - fraction * (range.to - range.from)
    const factor = deltaY > 0 ? zoomStep : 1 / zoomStep
    const from = anchor + (range.from - anchor) * factor
    const to = anchor + (range.to - anchor) * factor

    if (to > from) priceScale().setVisibleRange({ from, to })
  }

  function zoomTimeScale(clientX: number, deltaY: number): void {
    const range = timeScale().getVisibleLogicalRange()
    if (!range) return

    const rect = container.getBoundingClientRect()
    const coordinate = Math.min(
      Math.max(0, clientX - rect.left),
      timeScale().width(),
    )
    const anchor =
      timeScale().coordinateToLogical(coordinate) ??
      (range.from + range.to) / 2

    const factor = deltaY > 0 ? zoomStep : 1 / zoomStep
    const from = anchor + (range.from - anchor) * factor
    const to = anchor + (range.to - anchor) * factor

    if (to > from) timeScale().setVisibleLogicalRange({ from, to })
  }

  function onWheel(event: WheelEvent): void {
    // TradingView-style modifier zoom:
    // Shift + wheel = horizontal (time/X) zoom.
    // Ctrl + wheel = vertical (price/Y) zoom.
    if (event.shiftKey) {
      event.preventDefault()
      event.stopPropagation()
      zoomTimeScale(event.clientX, event.deltaY)
      return
    }

    if (event.ctrlKey) {
      event.preventDefault()
      event.stopPropagation()
      zoomPriceScale(event.clientY, event.deltaY)
      return
    }

    // Without modifiers, retain native chart scrolling/zoom behavior.
    if (!isOverPriceAxis(event.clientX, event.clientY)) return

    event.preventDefault()
    event.stopPropagation()
    zoomPriceScale(event.clientY, event.deltaY)
  }

  let activeDrawingTool = false
  let dragging = false
  let activePointerId: number | null = null
  let startX = 0
  let startY = 0
  let startTimeRange: LogicalRange | null = null
  let startPriceRange: PriceRange | null = null
  let originalCursor = ''
  let originalCanvasCursors: string[] = []

  function setPanCursor(active: boolean): void {
    if (active) {
      originalCursor = container.style.cursor
      const canvases = [...container.querySelectorAll('canvas')]
      originalCanvasCursors = canvases.map(canvas => canvas.style.cursor)
      container.style.cursor = 'grabbing'
      canvases.forEach(canvas => { canvas.style.cursor = 'grabbing' })
      container.classList.add('is-panning')
      return
    }

    container.style.cursor = originalCursor
    container.querySelectorAll('canvas').forEach((canvas, index) => {
      canvas.style.cursor = originalCanvasCursors[index] ?? ''
    })
    originalCanvasCursors = []
    container.classList.remove('is-panning')
  }

  function onDrawingControlsState(event: Event): void {
    const detail = (event as CustomEvent<{ activeTool?: string | null }>).detail
    activeDrawingTool = Boolean(detail?.activeTool)
  }

  function onPointerDown(event: PointerEvent): void {
    if (
      event.pointerType !== 'mouse' ||
      (event.button !== 0 && event.button !== 2) ||
      !(event.target instanceof Node) ||
      !container.contains(event.target) ||
      isOverPriceAxis(event.clientX, event.clientY)
    ) {
      return
    }

    // Left mouse remains available to the active drawing tool.
    // Right mouse always pans the chart.
    if (event.button === 0 && activeDrawingTool) return

    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('button, input, select, textarea, [data-no-chart-pan]')) return

    const timeRange = timeScale().getVisibleLogicalRange()
    if (!timeRange) return

    dragging = true
    activePointerId = event.pointerId
    startX = event.clientX
    startY = event.clientY
    startTimeRange = { from: timeRange.from, to: timeRange.to }

    // Price movement is manual only in Free mode. Auto keeps fitting prices.
    const freePan = options.isFreePan?.() ?? false
    const priceRange = freePan ? priceScale().getVisibleRange() : null
    startPriceRange = priceRange
      ? { from: priceRange.from, to: priceRange.to }
      : null

    setPanCursor(true)

    event.preventDefault()
    if (event.button === 2) event.stopPropagation()
  }

  function onPointerMove(event: PointerEvent): void {
    if (!dragging || event.pointerId !== activePointerId || !startTimeRange) return

    const timeWidth = Math.max(1, timeScale().width())
    const logicalPerPixel = (startTimeRange.to - startTimeRange.from) / timeWidth
    const deltaX = (event.clientX - startX) * logicalPerPixel

    timeScale().setVisibleLogicalRange({
      from: startTimeRange.from - deltaX,
      to: startTimeRange.to - deltaX,
    })

    if (startPriceRange) {
      const pricePerPixel =
        (startPriceRange.to - startPriceRange.from) / paneHeight()
      const deltaY = (event.clientY - startY) * pricePerPixel

      priceScale().setVisibleRange({
        from: startPriceRange.from + deltaY,
        to: startPriceRange.to + deltaY,
      })
    }

    event.preventDefault()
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
    startTimeRange = null
    startPriceRange = null
    setPanCursor(false)
  }

  function onContextMenu(event: MouseEvent): void {
    if (container.contains(event.target as Node)) event.preventDefault()
  }

  const onBlur = () => stopDragging()

  container.addEventListener('wheel', onWheel, { passive: false, capture: true })
  // Bubble phase is intentional: DrawingManager handles pointerdown in capture phase
  // on the chart element and stops propagation when a drawing is hit. That lets
  // drawing selection/drag win, while empty-chart drags reach this pan handler.
  container.addEventListener('pointerdown', onPointerDown)
  container.addEventListener('contextmenu', onContextMenu)
  window.addEventListener('pointermove', onPointerMove, { passive: false })
  window.addEventListener('pointerup', stopDragging)
  window.addEventListener('pointercancel', stopDragging)
  window.addEventListener('blur', onBlur)
  window.addEventListener('trade:drawing-controls-state', onDrawingControlsState)

  return () => {
    stopDragging()
    container.removeEventListener('wheel', onWheel, true)
    container.removeEventListener('pointerdown', onPointerDown)
    container.removeEventListener('contextmenu', onContextMenu)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', stopDragging)
    window.removeEventListener('pointercancel', stopDragging)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('trade:drawing-controls-state', onDrawingControlsState)
  }
}
