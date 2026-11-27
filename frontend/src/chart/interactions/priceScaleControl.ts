import type {IChartApi} from 'lightweight-charts'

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
        const r = container.getBoundingClientRect()
        const w = ps().width() + 6 // کمی tolerance
        const inPaneY = cy >= r.top && cy <= r.bottom - chart.timeScale().height()
        return inPaneY && cx >= r.right - w && cx <= r.right
    }

    // زوم Y حول نشانگر
    function zoomY(clientY: number, deltaY: number): void {
        const range = ps().getVisibleRange()
        if (!range) return
        const r = container.getBoundingClientRect()
        const frac = Math.min(1, Math.max(0, (clientY - r.top) / paneHeight()))
        const anchor = range.to - frac * (range.to - range.from)
        const scale = deltaY > 0 ? step : 1 / step
        const from = anchor + (range.from - anchor) * scale
        const to = anchor + (range.to - anchor) * scale
        if (to > from) ps().setVisibleRange({from, to}) // خودش autoScale را false می‌کند
    }

    function onWheel(e: WheelEvent): void {
        if (!overAxis(e.clientX, e.clientY)) return
        e.preventDefault()
        e.stopPropagation() // جلوی زوم X را بگیر
        zoomY(e.clientY, e.deltaY)
    }

    // پن آزاد Y
    let dragging = false
    let startY = 0
    let start: { from: number; to: number } | null = null

    function onDown(e: MouseEvent): void {
        if (e.button !== 0 || overAxis(e.clientX, e.clientY)) return
        const allow = (options.isFreePan?.() ?? false) || ps().options().autoScale === false || e.shiftKey
        if (!allow) return
        const range = ps().getVisibleRange()
        if (!range) return
        dragging = true
        startY = e.clientY
        start = {from: range.from, to: range.to}
    }

    function onMove(e: MouseEvent): void {
        if (!dragging || !start) return
        const dy = e.clientY - startY
        const perPx = (start.to - start.from) / paneHeight()
        const delta = dy * perPx
        ps().setVisibleRange({from: start.from + delta, to: start.to + delta})
    }

    function onUp(): void {
        dragging = false;
        start = null
    }

    container.addEventListener('wheel', onWheel, {passive: false, capture: true})
    container.addEventListener('mousedown', onDown, {capture: true})
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)

    return () => {
        container.removeEventListener('wheel', onWheel, {capture: true} as EventListenerOptions)
        container.removeEventListener('mousedown', onDown, {capture: true} as EventListenerOptions)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
    }
}