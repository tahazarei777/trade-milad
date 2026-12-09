import {
    type DataPoint,
    defaultStyleFor,
    type Drawing,
    type DrawingKind,
    DrawingManager,
    findOverlaySpec,
    type MagnetMode,
    setDefaultStyleOverride,
} from 'lightweight-charts-drawing'

import type {IChartApi, ISeriesApi, UTCTimestamp} from 'lightweight-charts'
import {
    drawingKindFromToolId,
    type DrawingSettingsForm,
    drawingTimeInSeconds,
    getDrawingToolContentDefaults,
    getDrawingToolStyleDefaults,
    getPositionToolSettings,
    isPositionKind,
    positionPriceErrors,
} from './drawing-settings.service'

type MarketIdentity = {
    exchange: string
    symbol: string
    timeframe: string
}

type ServerDrawing = {
    id: string
    tool_id: string
    geometry: Record<string, any>
    style: Record<string, any>
    is_visible: boolean
    is_locked: boolean
    z_index: number
}

type DrawingPayload = Omit<ServerDrawing, 'id'> & MarketIdentity

type NoticeLevel = 'info' | 'success' | 'warning' | 'error'
type Notify = (title: string, message: string, level?: NoticeLevel) => void

const TOOLBAR_ID_BY_KIND: Record<string, string> = {
    'trend-line': 'trend_line',
    ray: 'ray',
    'horizontal-ray': 'horizontal_ray',
    'horizontal-line': 'horizontal_line',
    'vertical-line': 'vertical_line',
    'cross-line': 'cross_line',
    'price-range': 'price_range',
    'date-range': 'date_range',
    'date-and-price-range': 'date_price_range',
    'long-position': 'long_position',
    'short-position': 'short_position',
    text: 'text',
}

const GEOMETRY_FIELDS = [
    'text', 'name', 'glyph', 'fmt', 'anchored', 'closed', 'image', 'pattern', 'ghost', 'visibility', 'group', 'owner',
] as const satisfies ReadonlyArray<keyof Drawing>
const PATCH_FIELDS = ['geometry', 'style', 'is_visible', 'is_locked', 'z_index'] as const

function timeframeToInterval(timeframe: string): string {
    const values: Record<string, string> = {
        '1m': '1', '5m': '5', '15m': '15', '30m': '30',
        '1h': '60', '4h': '240', '8h': '480', '12h': '720',
        '1d': '1D', '1w': '1W', '1M': '1M',
    }
    return values[timeframe] ?? timeframe
}

function readPoints(raw: unknown): DataPoint[] {
    if (!Array.isArray(raw)) return []
    return raw.flatMap(point => {
        const time = drawingTimeInSeconds(point?.time)
        const value = point?.price
        const price = typeof value === 'string' && value.trim() ? Number(value) : value
        if (time === null || !Number.isFinite(price)) return []
        return [{...point, time: time as UTCTimestamp, price}]
    })
}

function normalizeKind(rawToolId: string): DrawingKind | null {
    const kind = drawingKindFromToolId(rawToolId)
    return findOverlaySpec(kind)?.kind ?? null
}

function storedPointCount(kind: DrawingKind, placementPoints: number): number {
    if (isPositionKind(kind)) return 2
    if (kind === 'curve') return 3
    if (kind === 'double-curve') return 4
    return placementPoints
}

export class DrawingEngineHost {
    private manager: DrawingManager | null = null
    private readonly serverIds = new Map<string, string>()
    private readonly serverSnapshots = new Map<string, string>()
    private readonly unsubscribers: Array<() => void> = []
    private readonly apiRoot = '/api/drawings'

    private getTimeframeSeconds(): number {
        const tf = this.getMarket().timeframe
        const map: Record<string, number> = {
            '1m': 60,
            '5m': 300,
            '15m': 900,
            '30m': 1800,
            '1h': 3600,
            '4h': 14400,
            '8h': 28800,
            '12h': 43200,
            '1d': 86400,
            '1w': 604800,
            '1M': 2592000,
        }
        return map[tf] ?? 3600
    }

    private readonly chart: IChartApi
    private readonly series: ISeriesApi<any>
    private readonly container: HTMLElement
    private readonly getMarket: () => MarketIdentity
    private readonly notify: Notify

    private activeToolId: string | null = null
    private keepDrawing = false
    private magnet: MagnetMode = 'off'
    private objectTreeOpen = false
    private objectTree: HTMLElement | null = null

    private hydrateInProgress = false
    private suppressHistory = false
    private stopping = false
    private destroyed = false
    private persistTimer: number | null = null
    private historyTimer: number | null = null
    private persistQueue: Promise<void> = Promise.resolve()
    private history: string[] = []
    private historyIndex = -1
    private originalContainerPosition = ''
    private changedContainerPosition = false

    constructor(
        chart: IChartApi,
        series: ISeriesApi<any>,
        container: HTMLElement,
        getMarket: () => MarketIdentity,
        notify: Notify,
    ) {
        this.chart = chart
        this.series = series
        this.container = container
        this.getMarket = getMarket
        this.notify = notify
    }

    async start(): Promise<void> {
        const market = this.getMarket()
        setDefaultStyleOverride((kind) => ({
            color: '#f0b90b',
            width: 2,
            lineStyle: 'solid',
            ...getDrawingToolStyleDefaults(kind),
        }))
        // Register before DrawingManager so this capture listener gets the
        // selected-object double-click before its built-in text-edit listener.
        this.container.addEventListener('dblclick', this.onDrawingDoubleClick, true)
        window.addEventListener('trade:drawing-tool-select', this.onToolSelect)
        window.addEventListener('trade:drawing-action', this.onDrawingAction)
        window.addEventListener('trade:drawing-settings-dismiss', this.onDrawingSettingsDismiss)
        window.addEventListener('trade:drawing-object-action', this.onDrawingObjectAction)
        window.addEventListener('keydown', this.onUndoRedoKey)
        window.addEventListener('keydown', this.onCtrlDKey)
        this.container.addEventListener('pointerdown', this.onContainerPointerDownForCtrl, true)
        this.container.addEventListener('pointerup', this.onContainerPointerUpForCtrl, true)
        window.addEventListener('trade:drawing-select-region', this.onSelectRegion)
        window.addEventListener('trade:drawing-delete-selected', this.onDeleteSelected)
        this.manager = new DrawingManager(this.chart, this.series, {
            magnet: this.magnet,
            stayInDrawingMode: this.keepDrawing,
            interval: timeframeToInterval(market.timeframe),
            keyboard: true,
            interactive: true,
        })

        this.attachManagerEvents()
        window.addEventListener('trade:drawing-tool-select', this.onToolSelect)
        window.addEventListener('trade:drawing-action', this.onDrawingAction)
        window.addEventListener('trade:drawing-settings-dismiss', this.onDrawingSettingsDismiss)
        window.addEventListener('trade:drawing-object-action', this.onDrawingObjectAction)
        const updateSelectionPosition = () => this.scheduleSelectedDrawingSettingsPosition()
        this.chart.timeScale().subscribeVisibleTimeRangeChange(updateSelectionPosition)
        this.unsubscribers.push(() => this.chart.timeScale().unsubscribeVisibleTimeRangeChange(updateSelectionPosition))

        const selectionResizeObserver = new ResizeObserver(updateSelectionPosition)
        selectionResizeObserver.observe(this.chart.chartElement())
        this.unsubscribers.push(() => selectionResizeObserver.disconnect())
        window.addEventListener('keydown', this.onUndoRedoKey)

        await this.loadDrawings()
        this.pushHistorySnapshot()
        this.emitControlsState()
        this.renderObjectTree()
    }

    private attachManagerEvents(): void {
        if (!this.manager) return

        this.unsubscribers.push(
            this.manager.on('change', () => {
                this.renderObjectTree()
                this.scheduleSelectedDrawingSettingsPosition()

                if (this.hydrateInProgress) return

                this.schedulePersist()
                if (!this.suppressHistory) this.scheduleHistorySnapshot()
            }),
        )

        this.unsubscribers.push(
            this.manager.on('gestureEnd', () => {
                if (!this.hydrateInProgress && !this.suppressHistory) {
                    this.pushHistorySnapshot()
                    this.schedulePersist()
                }
            }),
        )

        this.unsubscribers.push(
            this.manager.on('selection', () => {
                this.renderObjectTree()
                // Never run UI code inside DrawingManager's synchronous selection event:
                // an exception here would interrupt the library's placement/drag flow.
                this.scheduleSelectedDrawingSettingsRequest()
            }),
        )

        this.unsubscribers.push(
            this.manager.on('add', drawing => this.applyPositionToolDefaults(drawing as any)),
        )
        this.unsubscribers.push(
            this.manager.on('add', drawing => this.applyDrawingContentDefaults(drawing as any)),
        )

        this.unsubscribers.push(
            this.manager.on('tool', kind => {
                if (kind === null) {
                    this.activeToolId = null
                } else if (
                    !this.activeToolId ||
                    normalizeKind(this.activeToolId) !== kind
                ) {
                    this.activeToolId = TOOLBAR_ID_BY_KIND[kind] ?? kind.replace(/-/g, '_')
                }

                this.emitControlsState()
            }),
        )

        this.unsubscribers.push(
            this.manager.on('textEdit', drawing => this.editText(drawing)),
        )
    }


    private applyDrawingContentDefaults(drawing: any): void {
        if (!this.manager || this.hydrateInProgress || this.suppressHistory || !drawing) return
        const defaults = getDrawingToolContentDefaults(drawing.kind)
        const updated: any = {...drawing}
        let changed = false

        if (typeof defaults.text === 'string' && !String(drawing.text ?? '').trim()) {
            updated.text = defaults.text
            changed = true
        }
        if (typeof defaults.name === 'string' && !String(drawing.name ?? '').trim()) {
            updated.name = defaults.name
            changed = true
        }

        if (changed) this.manager.update(updated)
    }

    private applyPositionToolDefaults(drawing: any): void {
        if (!this.manager || this.hydrateInProgress || this.suppressHistory || !drawing) return
        if (drawing.kind !== 'long-position' && drawing.kind !== 'short-position') return

        const toolId = drawing.kind === 'long-position' ? 'long_position' : 'short_position'
        const values = getPositionToolSettings(toolId)
        const entryPrice = Number(drawing.points?.[0]?.price)
        if (!Number.isFinite(entryPrice) || entryPrice <= 0) return

        const style = {
            ...(drawing.style ?? {}),
            stopLevel: entryPrice * values.stopPercent / 100,
            profitLevel: entryPrice * values.targetPercent / 100,
            accountSize: values.accountSize,
            riskPercent: values.riskPercent,
            leverage: values.leverage,
            lotSize: values.lotSize,
            stopColor: values.stopColor,
            targetColor: values.targetColor,
            stopTransparency: values.stopTransparency,
            targetTransparency: values.targetTransparency,
            showStats: values.showStats,
            compactStats: values.compactStats,
        }

        this.manager.update({...drawing, style} as any)
    }

    private emitSelectedDrawingSettings(selectedIds: readonly string[]): void {
        if (!this.manager || selectedIds.length !== 1) {
            window.dispatchEvent(new CustomEvent('trade:drawing-object-blur'))
            return
        }

        const drawing = this.manager.get(selectedIds[0])
        if (!drawing) {
            window.dispatchEvent(new CustomEvent('trade:drawing-object-blur'))
            return
        }

        window.dispatchEvent(new CustomEvent('trade:drawing-object-focus', {
            detail: {
                drawing: {
                    id: drawing.id,
                    kind: drawing.kind,
                    points: (drawing as any).points?.map((point: any) => ({...point})) ?? [],
                    style: {...(drawing as any).style ?? {}},
                    text: (drawing as any).text ?? '',
                    name: (drawing as any).name ?? '',
                    locked: (drawing as any).locked === true,
                },
                position: this.getDrawingSettingsAnchor(drawing as any),
            },
        }))
    }

    private getDrawingSettingsAnchor(drawing: any): { x: number; y: number } {
        const rect = this.chart.chartElement().getBoundingClientRect()
        const points = Array.isArray(drawing.points) ? drawing.points : []
        const coordinates: Array<{ x: number; y: number }> = points.flatMap((point: any) => {
            const time = drawingTimeInSeconds(point?.time)
            const price = Number(point?.price)
            const x = time === null ? null : this.chart.timeScale().timeToCoordinate(time as any)
            const y = Number.isFinite(price) ? this.series.priceToCoordinate(price) : null
            return x !== null && x !== undefined && y !== null
                ? [{x: rect.left + x, y: rect.top + y}]
                : []
        })

        if (!coordinates.length) {
            return {
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
            }
        }

        const center = coordinates.reduce<{ x: number; y: number }>(
            (
                acc: { x: number; y: number },
                point: { x: number; y: number },
            ) => ({
                x: acc.x + point.x,
                y: acc.y + point.y,
            }),
            {x: 0, y: 0},
        )
        return {
            x: center.x / coordinates.length,
            y: center.y / coordinates.length,
        }
    }

    private selectedPositionFrame: number | null = null
    private selectedSettingsFrame: number | null = null

    private scheduleSelectedDrawingSettingsRequest(): void {
        if (this.selectedSettingsFrame !== null) {
            window.cancelAnimationFrame(this.selectedSettingsFrame)
        }

        this.selectedSettingsFrame = window.requestAnimationFrame(() => {
            this.selectedSettingsFrame = null
            if (!this.manager) return

            try {
                this.emitSelectedDrawingSettings(this.manager.selection())
            } catch (error) {
                // Settings UI is optional; it must never break core drawing interactions.
                console.error('[drawing-settings] selection panel update failed', error)
                window.dispatchEvent(new CustomEvent('trade:drawing-object-blur'))
            }
        })
    }

    private scheduleSelectedDrawingSettingsPosition(): void {
        if (this.selectedPositionFrame !== null) return
        this.selectedPositionFrame = window.requestAnimationFrame(() => {
            this.selectedPositionFrame = null
            if (!this.manager) return
            const selectedIds = this.manager.selection()
            if (selectedIds.length !== 1) return
            const drawing = this.manager.get(selectedIds[0]) as any
            if (!drawing) return

            try {
                window.dispatchEvent(new CustomEvent('trade:drawing-object-position', {
                    detail: {
                        drawingId: drawing.id,
                        position: this.getDrawingSettingsAnchor(drawing),
                    },
                }))
            } catch (error) {
                console.debug('[drawing-settings] could not reposition selected panel', error)
            }
        })
    }

    private readonly onDrawingObjectAction = (event: Event): void => {
        if (!this.manager) return

        const detail = (event as CustomEvent<{
            drawingId?: string
            action?: 'delete' | 'hide' | 'toggle-lock' | 'duplicate'
        }>).detail
        const drawingId = detail?.drawingId
        const action = detail?.action
        if (!drawingId || !action || !this.manager.selection().includes(drawingId)) return

        const drawing = this.manager.get(drawingId) as any
        if (!drawing) return

        switch (action) {
            case 'duplicate':
                this.duplicateDrawing(drawing)
                break
            case 'delete':
                this.manager.remove(drawingId)
                break

            case 'hide':
                this.manager.setHidden(drawingId, true)
                break

            case 'toggle-lock':
                this.manager.update({
                    ...drawing,
                    locked: !drawing.locked,
                } as Drawing)
                // Keep the action panel open and update its lock label/state.
                this.emitSelectedDrawingSettings(this.manager.selection())
                break
        }
    }

    private duplicateDrawing(source: any): string | null {
        if (!this.manager || !source) return null
        const points: Array<{ time: any; price: any }> = Array.isArray(source.points)
            ? source.points
            : []
        if (!points.length) return null
        const times = points
            .map((p: any) => drawingTimeInSeconds(p?.time))
            .filter((t: any): t is number => t !== null && Number.isFinite(t))
        const prices = points
            .map((p: any) => Number(p?.price))
            .filter((p: any) => Number.isFinite(p))
        const isHorizontal = prices.length > 0 && prices.every(p => p === prices[0])
        const timeframeSec = this.getTimeframeSeconds()
        let timeOffsetSec = 0
        if (!isHorizontal) {
            if (times.length >= 2) {
                const span = Math.max(...times) - Math.min(...times)
                const gapSec = timeframeSec * 3
                timeOffsetSec = span + gapSec
            } else {
                timeOffsetSec = timeframeSec * 5
            }
        }
        const priceRef = prices[0]
        let priceOffset = 0
        if (priceRef && priceRef > 0) {
            const ratio = isHorizontal ? 0.02 : 0.0005
            priceOffset = priceRef * ratio
        }

        const {id: _oldId, ...rest} = source

        const newPoints = points.map((point: any) => {
            const oldTime = drawingTimeInSeconds(point?.time)
            const newTime = oldTime !== null && !isHorizontal
                ? (oldTime + timeOffsetSec) as UTCTimestamp
                : point.time

            const oldPrice = Number(point?.price)
            const newPrice = Number.isFinite(oldPrice)
                ? oldPrice + priceOffset
                : point.price

            return {...point, time: newTime, price: newPrice}
        })

        const copy = {
            ...rest,
            points: newPoints,
            locked: false,
            hidden: false,
            name: typeof rest.name === 'string' && rest.name.trim()
                ? `${rest.name} (کپی)`
                : rest.name,
        }

        const newId = this.manager.add(copy as any)
        if (!newId) return null

        this.manager.select([newId])

        this.pushHistorySnapshot()
        this.schedulePersist()

        return newId
    }

    private readonly onCtrlDKey = (event: KeyboardEvent): void => {
        if (!(event.ctrlKey || event.metaKey)) return
        if (event.key.toLowerCase() !== 'd') return
        if (!this.manager) return

        const selected = [...this.manager.selection()]
        if (!selected.length) return

        event.preventDefault()
        event.stopPropagation()

        for (const id of selected) {
            const drawing = this.manager.get(id) as any
            if (!drawing || drawing.locked === true) continue
            this.duplicateDrawing(drawing)
        }
    }

    private ctrlClickActive = false
    private ctrlClickStartX = 0
    private ctrlClickStartY = 0

    private readonly onContainerPointerDownForCtrl = (event: PointerEvent): void => {
        if (!event.ctrlKey || event.button !== 0 || !this.manager) {
            this.ctrlClickActive = false
            return
        }
        this.ctrlClickActive = true
        this.ctrlClickStartX = event.clientX
        this.ctrlClickStartY = event.clientY
    }

    private readonly onContainerPointerUpForCtrl = (event: PointerEvent): void => {
        if (!this.ctrlClickActive || !this.manager) {
            this.ctrlClickActive = false
            return
        }
        this.ctrlClickActive = false

        const dx = Math.abs(event.clientX - this.ctrlClickStartX)
        const dy = Math.abs(event.clientY - this.ctrlClickStartY)
        if (dx > 4 || dy > 4) return
        requestAnimationFrame(() => {
            if (!this.manager) return
            const selected = this.manager.selection()
            if (selected.length !== 1) return

            const drawing = this.manager.get(selected[0]) as any
            if (!drawing || drawing.locked === true) return

            this.duplicateDrawing(drawing)
        })
    }
    private readonly onSelectRegion = (event: Event): void => {
        if (!this.manager) return

        const region = (event as CustomEvent<{
            from: number
            to: number
            lowPrice: number
            highPrice: number
        }>).detail

        if (!region ||
            !Number.isFinite(region.from) ||
            !Number.isFinite(region.to) ||
            !Number.isFinite(region.lowPrice) ||
            !Number.isFinite(region.highPrice) ||
            region.to <= region.from ||
            region.highPrice <= region.lowPrice) {
            return
        }

        const timeScale = this.chart.timeScale()
        const selectedIds: string[] = []

        for (const drawing of this.manager.drawings()) {
            const points = (drawing as any).points as Array<{ time: unknown; price: unknown }> | undefined
            if (!Array.isArray(points) || !points.length) continue
            const isInside = points.some(point => {
                const time = drawingTimeInSeconds(point?.time)
                const price = Number(point?.price)
                if (time === null || !Number.isFinite(price)) return false

                if (price < region.lowPrice || price > region.highPrice) return false

                const x = timeScale.timeToCoordinate(time as any)
                if (x === null || x === undefined) return false

                const logical = timeScale.coordinateToLogical(x)
                if (logical === null || !Number.isFinite(logical)) return false

                return logical >= region.from && logical <= region.to
            })

            if (isInside) selectedIds.push(drawing.id)
        }

        if (selectedIds.length) {
            this.manager.select(selectedIds)
        } else {
            this.manager.select([])
        }
    }
    private readonly onDeleteSelected = (event: Event): void => {
        if (!this.manager) return

        const selected = [...this.manager.selection()]
        if (!selected.length) return

        let removed = 0
        for (const id of selected) {
            const drawing = this.manager.get(id) as any
            if (!drawing || drawing.locked === true) continue
            this.manager.remove(id)
            removed += 1
        }

        if (removed > 0) {
            this.pushHistorySnapshot()
            this.schedulePersist()
        }

        event.preventDefault()
    }
    private readonly onDrawingSettingsDismiss = (event: Event): void => {
        if (!this.manager) return
        const drawingId = (event as CustomEvent<{ drawingId?: string }>).detail?.drawingId
        if (!drawingId || !this.manager.selection().includes(drawingId)) return
        // Clear selection so clicking the same drawing again opens its panel.
        this.manager.select([])
    }

    private readonly onDrawingDoubleClick = (event: MouseEvent): void => {
        if (!this.manager) return

        // Read the selection synchronously; no timer is used for the double-click request.
        const selectedIds = this.manager.selection()
        if (selectedIds.length !== 1) return

        const drawing = this.manager.get(selectedIds[0])
        if (!drawing) return

        event.preventDefault()
        event.stopImmediatePropagation()

        window.dispatchEvent(new CustomEvent('trade:drawing-settings-request', {
            detail: {
                drawing: {
                    id: drawing.id,
                    kind: drawing.kind,
                    points: drawing.points.map(point => ({...point})),
                    style: {...drawing.style},
                    text: drawing.text ?? '',
                    name: drawing.name ?? '',
                },
                position: this.getDrawingSettingsAnchor(drawing),
            },
        }))
    }

    saveDrawingSettings(drawingId: string, values: DrawingSettingsForm): Promise<void> {
        return this.enqueuePersist(async () => {
            const manager = this.manager
            const drawing = manager?.get(drawingId)
            if (!manager || !drawing || this.stopping) {
                throw new Error('این شکل دیگر روی چارت وجود ندارد.')
            }
            if (drawing.locked) throw new Error('ابتدا قفل این شکل را باز کنید.')

            const style = {...drawing.style, ...values.style}
            const kind = drawing.kind
            const isPosition = isPositionKind(kind)
            if (isPosition) {
                const priceError = Object.values(positionPriceErrors(kind, values))[0]
                if (priceError) throw new Error(priceError)
                style.stopLevel = Math.abs(values.entryPrice - values.stopPrice)
                style.profitLevel = Math.abs(values.targetPrice - values.entryPrice)
                style.accountSize = values.accountSize
                style.riskPercent = values.riskPercent
                style.leverage = values.leverage
                style.lotSize = values.lotSize
            }

            const originalTime = drawingTimeInSeconds(drawing.points[0].time)
            const reference = values.points[0]
            const freehand = findOverlaySpec(drawing.kind)?.freehand === true
            const timeOffset = freehand && originalTime !== null && reference?.time != null
                ? reference.time - originalTime : 0
            const priceOffset = freehand && reference ? reference.price - drawing.points[0].price : 0
            let moved = false
            const points = drawing.points.map((point, index) => {
                const original = drawingTimeInSeconds(point.time)
                const time = freehand && original !== null ? original + timeOffset : values.points[index]?.time
                const price = isPosition ? values.entryPrice
                    : freehand ? point.price + priceOffset : values.points[index]?.price
                if (time == null || !Number.isFinite(time) || Math.abs(time) > 8.64e12 ||
                    price === undefined || !Number.isFinite(price)) {
                    throw new Error('زمان یا قیمت یکی از مختصات معتبر نیست.')
                }
                if (time !== original || price !== point.price) moved = true
                return {...point, time: time as UTCTimestamp, price}
            })

            // Mapping preserves the number and order of the tool's anchors.
            const updated = {
                ...drawing,
                points,
                style,
                text: values.text || (drawing.text !== undefined ? '' : undefined),
                name: values.name.trim() || undefined,
                anchored: moved ? undefined : drawing.anchored,
            } as Drawing

            const layer = manager.drawings().indexOf(drawing)
            await this.persistDrawing(updated, layer)
            if (manager.get(drawingId) === drawing) {
                manager.update(updated)
                this.pushHistorySnapshot()
            }
        })
    }

    private readonly onToolSelect = (event: Event): void => {
        if (!this.manager) return

        const toolId = (event as CustomEvent<{ toolId?: string | null }>).detail?.toolId
        this.activeToolId = toolId || null

        const kind = toolId ? normalizeKind(toolId) : null
        this.manager.setTool(kind)
        this.emitControlsState()
    }

    private readonly onDrawingAction = (event: Event): void => {
        if (!this.manager) return

        const action = (event as CustomEvent<{ action?: string }>).detail?.action

        switch (action) {
            case 'undo':
                this.undo()
                break
            case 'redo':
                this.redo()
                break
            case 'toggle-keep-drawing':
                this.keepDrawing = !this.keepDrawing
                this.manager.setStayInDrawingMode(this.keepDrawing)
                this.emitControlsState()
                break
            case 'cycle-magnet':
                this.magnet = this.magnet === 'off'
                    ? 'weak'
                    : this.magnet === 'weak'
                        ? 'strong'
                        : 'off'
                this.manager.setMagnet(this.magnet)
                this.emitControlsState()
                break
            case 'toggle-object-tree':
                this.objectTreeOpen = !this.objectTreeOpen
                this.renderObjectTree()
                this.emitControlsState()
                break
            case 'clear-all':
                if (window.confirm('تمام ترسیم‌های باز این نماد حذف شوند؟')) {
                    for (const drawing of [...this.manager.drawings()]) {
                        if (!drawing.locked) this.manager.remove(drawing.id)
                    }
                    this.schedulePersist()
                }
                break
        }
    }

    private readonly onUndoRedoKey = (event: KeyboardEvent): void => {
        if (!(event.ctrlKey || event.metaKey)) return

        const key = event.key.toLowerCase()
        if (key === 'z') {
            event.preventDefault()
            event.stopPropagation()
            if (event.shiftKey) this.redo()
            else this.undo()
        } else if (key === 'y') {
            event.preventDefault()
            event.stopPropagation()
            this.redo()
        }
    }

    private emitControlsState(): void {
        window.dispatchEvent(new CustomEvent('trade:drawing-controls-state', {
            detail: {
                activeTool: this.activeToolId,
                keepDrawing: this.keepDrawing,
                magnet: this.magnet,
                treeOpen: this.objectTreeOpen,
                canUndo: this.historyIndex > 0,
                canRedo: this.historyIndex >= 0 && this.historyIndex < this.history.length - 1,
            },
        }))
    }

    private async loadDrawings(): Promise<void> {
        if (!this.manager) return

        const market = this.getMarket()
        const query = new URLSearchParams({
            exchange: market.exchange,
            symbol: market.symbol,
            timeframe: market.timeframe,
        })

        try {
            const response = await fetch(`${this.apiRoot}?${query.toString()}`, {
                headers: {Accept: 'application/json'},
            })

            if (!response.ok) {
                throw new Error(`دریافت ترسیم‌ها ناموفق بود (${response.status})`)
            }

            const payload = await response.json() as { drawings?: ServerDrawing[] }
            if (this.stopping || this.destroyed || !this.manager) return

            const rows = Array.isArray(payload.drawings) ? payload.drawings : []
            let skipped = 0

            this.hydrateInProgress = true

            rows.sort((a, b) => Number(a.z_index ?? 0) - Number(b.z_index ?? 0))

            for (const row of rows) {
                if (this.stopping || this.destroyed || !this.manager) break

                const kind = normalizeKind(row.tool_id)
                const spec = kind && findOverlaySpec(kind)
                if (!kind || !spec) {
                    skipped += 1
                    continue
                }

                // Older releases moved anchors after the second point into legacyExtraPoints.
                const points = [...readPoints(row.geometry?.points), ...readPoints(row.geometry?.legacyExtraPoints)]
                const expected = storedPointCount(kind, spec.pointCount)
                if (points.length < expected) {
                    skipped += 1
                    continue
                }
                const pointLimit = spec.variableLength || spec.freehand ? points.length : expected

                const geometryExtras = {...(row.geometry ?? {})}
                delete geometryExtras.points
                delete geometryExtras.version
                delete geometryExtras.legacyExtraPoints

                const loadedDrawing: Record<string, any> = {
                    kind,
                    points: points.slice(0, pointLimit),
                    style: {...defaultStyleFor(kind), ...row.style},
                    hidden: row.is_visible === false,
                    locked: row.is_locked === true,
                    legacyToolId: row.tool_id,
                    legacyExtraPoints: points.slice(pointLimit),
                    legacyGeometryExtras: geometryExtras,
                }

                for (const key of GEOMETRY_FIELDS) {
                    if (geometryExtras[key] !== undefined) loadedDrawing[key] = geometryExtras[key]
                    delete geometryExtras[key]
                }

                const managerId = this.manager.add(loadedDrawing as any)

                this.serverIds.set(managerId, String(row.id))
            }

            const loadedDrawings = [...this.manager.drawings()] as any[]
            loadedDrawings.forEach((drawing, index) => {
                if (this.serverIds.has(drawing.id)) {
                    this.serverSnapshots.set(
                        drawing.id,
                        JSON.stringify(this.toApiPayload(drawing, index)),
                    )
                }
            })

            if (skipped > 0) {
                this.notify(
                    'ترسیم‌های قدیمی',
                    `${skipped} ترسیم به‌دلیل نوع یا ساختار ناسازگار بارگذاری نشد.`,
                    'warning',
                )
            }
        } catch (error) {
            this.notify(
                'بارگذاری ترسیم‌ها',
                error instanceof Error ? error.message : 'خطای نامشخص در دریافت ترسیم‌ها',
                'error',
            )
        } finally {
            this.hydrateInProgress = false
        }
    }

    private schedulePersist(): void {
        if (this.stopping || this.destroyed) return

        if (this.persistTimer !== null) {
            window.clearTimeout(this.persistTimer)
        }

        this.persistTimer = window.setTimeout(() => {
            this.persistTimer = null
            void this.persistAll()
        }, 450)
    }

    private scheduleHistorySnapshot(): void {
        if (this.historyTimer !== null) {
            window.clearTimeout(this.historyTimer)
        }

        this.historyTimer = window.setTimeout(() => {
            this.historyTimer = null
            this.pushHistorySnapshot()
        }, 500)
    }

    private pushHistorySnapshot(): void {
        if (!this.manager || this.suppressHistory || this.hydrateInProgress) return

        const snapshot = this.manager.exportJSON()
        if (this.history[this.historyIndex] === snapshot) return

        this.history = this.history.slice(0, this.historyIndex + 1)
        this.history.push(snapshot)

        if (this.history.length > 100) this.history.shift()
        this.historyIndex = this.history.length - 1
        this.emitControlsState()
    }

    private restoreHistory(targetIndex: number): void {
        if (!this.manager || targetIndex < 0 || targetIndex >= this.history.length) return

        const snapshot = JSON.parse(this.history[targetIndex]) as Drawing[]
        this.suppressHistory = true

        try {
            this.manager.clear()
            for (const drawing of snapshot) {
                // DrawingManager.add keeps a supplied id when the object is spread
                // into its internal model. This preserves the API-id mapping.
                this.manager.add(drawing as any)
            }
            this.historyIndex = targetIndex
            this.emitControlsState()
        } finally {
            this.suppressHistory = false
        }

        this.renderObjectTree()
        this.schedulePersist()
    }

    private undo(): void {
        if (this.historyIndex > 0) this.restoreHistory(this.historyIndex - 1)
    }

    private redo(): void {
        if (this.historyIndex < this.history.length - 1) {
            this.restoreHistory(this.historyIndex + 1)
        }
    }

    private toApiPayload(drawing: Drawing & {
        legacyToolId?: string
        legacyExtraPoints?: DataPoint[]
        legacyGeometryExtras?: Record<string, unknown>
    }, zIndex: number): DrawingPayload {
        const market = this.getMarket()
        const geometry: Record<string, any> = {
            ...(drawing.legacyGeometryExtras ?? {}),
            version: 1,
            points: readPoints(drawing.points),
        }

        if (Array.isArray(drawing.legacyExtraPoints) && drawing.legacyExtraPoints.length) {
            geometry.legacyExtraPoints = drawing.legacyExtraPoints
        }
        for (const key of GEOMETRY_FIELDS) {
            if (drawing[key] !== undefined) geometry[key] = drawing[key]
        }

        return {
            exchange: market.exchange,
            symbol: market.symbol,
            timeframe: market.timeframe,
            tool_id: drawing.legacyToolId || String(drawing.kind).replace(/-/g, '_'),
            geometry,
            style: drawing.style ?? {},
            is_visible: drawing.hidden !== true,
            is_locked: drawing.locked === true,
            z_index: zIndex,
        }
    }

    private async persistSnapshot(): Promise<void> {
        if (!this.manager) return

        const drawings = [...this.manager.drawings()]
        const currentIds = new Set(drawings.map(drawing => drawing.id))

        // Delete server records whose local drawings no longer exist.
        for (const [localId, serverId] of [...this.serverIds.entries()]) {
            if (currentIds.has(localId)) continue

            const response = await fetch(`${this.apiRoot}/${encodeURIComponent(serverId)}`, {
                method: 'DELETE',
            })

            if (!response.ok && response.status !== 404) {
                throw new Error(`حذف ترسیم از سرور ناموفق بود (${response.status})`)
            }

            this.serverIds.delete(localId)
            this.serverSnapshots.delete(localId)
        }

        let saveError: unknown
        for (const [index, drawing] of drawings.entries()) {
            try {
                await this.persistDrawing(drawing, index)
            } catch (error) {
                saveError ??= error
            }
        }
        if (saveError) throw saveError
    }

    private async persistDrawing(drawing: Drawing, index: number): Promise<void> {
        const body = this.toApiPayload(drawing, index)
        const serialized = JSON.stringify(body)
        const snapshot = this.serverSnapshots.get(drawing.id)
        const serverId = this.serverIds.get(drawing.id)
        const headers = {'Content-Type': 'application/json'}
        if (serverId) {
            if (snapshot === serialized) return
            const previous: DrawingPayload | undefined = snapshot ? JSON.parse(snapshot) : undefined
            const locked = previous?.is_locked && body.is_locked
            const fields = locked ? ['is_visible'] as const : PATCH_FIELDS
            const patch = Object.fromEntries(fields
                .filter(key => JSON.stringify(previous?.[key]) !== JSON.stringify(body[key]))
                .map(key => [key, body[key]]))
            if (!Object.keys(patch).length) return

            const response = await fetch(`${this.apiRoot}/${encodeURIComponent(serverId)}`, {
                method: 'PATCH', headers, body: JSON.stringify(patch), signal: AbortSignal.timeout(12000),
            })
            if (response.ok) {
                this.serverSnapshots.set(drawing.id, locked ? JSON.stringify({...previous, ...patch}) : serialized)
                return
            }
            if (response.status === 409) throw new Error('ترسیم در سرور قفل شده یا هم‌زمان تغییر کرده است.')
            if (response.status !== 404) throw new Error(`ذخیره تغییرات ترسیم ناموفق بود (${response.status})`)
            this.serverIds.delete(drawing.id)
            this.serverSnapshots.delete(drawing.id)
        }

        const response = await fetch(this.apiRoot, {
            method: 'POST', headers, body: serialized, signal: AbortSignal.timeout(12000),
        })
        if (!response.ok) throw new Error(`ذخیره ترسیم جدید ناموفق بود (${response.status})`)
        const saved = await response.json() as { id?: string }
        if (!saved.id) throw new Error('پاسخ سرور شناسه ترسیم جدید را ندارد.')
        this.serverIds.set(drawing.id, saved.id)
        this.serverSnapshots.set(drawing.id, serialized)
    }

    private enqueuePersist(operation: () => Promise<void>): Promise<void> {
        const job = this.persistQueue.then(operation)
        this.persistQueue = job.catch(() => {
        })
        return job
    }

    private persistAll(): Promise<void> {
        if (!this.manager || this.destroyed) return Promise.resolve()
        return this.enqueuePersist(() => this.persistSnapshot()).catch(error => {
            this.notify(
                'ذخیره ترسیم‌ها',
                error instanceof Error ? error.message : 'ذخیره ترسیم‌ها ناموفق بود.',
                'error',
            )
        })

    }

    private editText(drawing: Drawing): void {
        const current = (drawing as any).text ?? ''
        const next = window.prompt('متن ترسیم را وارد کن:', current)
        if (next === null || !this.manager) return

        this.manager.update({...drawing, text: next} as any)
    }

    private renderObjectTree(): void {
        if (!this.objectTreeOpen || !this.manager) {
            this.objectTree?.remove()
            this.objectTree = null
            return
        }

        if (!this.objectTree) {
            if (!this.changedContainerPosition) {
                const computedPosition = window.getComputedStyle(this.container).position
                this.originalContainerPosition = this.container.style.position

                if (!computedPosition || computedPosition === 'static') {
                    this.container.style.position = 'relative'
                    this.changedContainerPosition = true
                }
            }

            this.objectTree = document.createElement('aside')
            Object.assign(this.objectTree.style, {
                position: 'absolute',
                top: '12px',
                right: '12px',
                zIndex: '80',
                width: '250px',
                maxHeight: 'min(65vh, 520px)',
                overflowY: 'auto',
                padding: '10px',
                boxSizing: 'border-box',
                border: '1px solid #303642',
                borderRadius: '8px',
                background: 'rgba(23, 27, 38, .97)',
                color: '#d1d4dc',
                font: '12px Arial, sans-serif',
                boxShadow: '0 8px 28px rgba(0,0,0,.35)',
                direction: 'rtl',
            })
            this.objectTree.addEventListener('pointerdown', event => event.stopPropagation())
            this.objectTree.addEventListener('click', event => event.stopPropagation())
            this.container.append(this.objectTree)
        }

        const panel = this.objectTree
        panel.replaceChildren()

        const header = document.createElement('div')
        Object.assign(header.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '8px',
            paddingBottom: '7px',
            borderBottom: '1px solid #303642',
            fontWeight: 'bold',
        })
        const title = document.createElement('span')
        title.textContent = `اشیای نمودار (${this.manager.drawings().length})`
        const close = document.createElement('button')
        close.type = 'button'
        close.textContent = '×'
        close.title = 'بستن'
        close.style.cssText = 'border:0;background:transparent;color:#d1d4dc;font-size:20px;cursor:pointer'
        close.addEventListener('click', () => {
            this.objectTreeOpen = false
            this.renderObjectTree()
            this.emitControlsState()
        })
        header.append(title, close)
        panel.append(header)

        const drawings = [...this.manager.drawings()].reverse() as any[]
        if (!drawings.length) {
            const empty = document.createElement('div')
            empty.textContent = 'هنوز ترسیمی ثبت نشده است.'
            empty.style.cssText = 'padding:10px 4px;color:#9298a5'
            panel.append(empty)
            return
        }

        for (const drawing of drawings) {
            const row = document.createElement('div')
            Object.assign(row.style, {
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 0',
                borderBottom: '1px solid rgba(120,130,145,.18)',
            })

            const select = document.createElement('button')
            select.type = 'button'
            select.textContent = String(drawing.name || drawing.text || drawing.kind)
            select.title = 'انتخاب ترسیم'
            select.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;border:0;background:transparent;color:#d1d4dc;cursor:pointer'
            if (this.manager.selection().includes(drawing.id)) {
                select.style.color = '#f0b90b'
            }
            select.addEventListener('click', () => this.manager?.select([drawing.id]))

            const visibility = document.createElement('button')
            visibility.type = 'button'
            visibility.textContent = drawing.hidden ? 'نمایش' : 'مخفی'
            visibility.title = drawing.hidden ? 'نمایش ترسیم' : 'مخفی کردن ترسیم'
            visibility.style.cssText = 'border:1px solid #454d5b;border-radius:4px;background:#202635;color:#d1d4dc;padding:4px;cursor:pointer'
            visibility.addEventListener('click', () => {
                this.manager?.setHidden(drawing.id, !drawing.hidden)
            })

            const remove = document.createElement('button')
            remove.type = 'button'
            remove.textContent = 'حذف'
            remove.title = drawing.locked ? 'ترسیم قفل شده است' : 'حذف ترسیم'
            remove.disabled = drawing.locked === true
            remove.style.cssText = 'border:1px solid #713d43;border-radius:4px;background:#3a2228;color:#ffb4b4;padding:4px;cursor:pointer'
            remove.addEventListener('click', () => {
                if (!drawing.locked) this.manager?.remove(drawing.id)
            })

            const settings = document.createElement('button')
            settings.type = 'button'
            settings.textContent = '⚙'
            settings.title = 'تنظیمات ترسیم'
            settings.disabled = drawing.locked === true
            settings.style.cssText = 'border:1px solid #454d5b;border-radius:4px;background:#202635;color:#d1d4dc;padding:4px 6px;cursor:pointer'
            settings.addEventListener('click', () => {
                if (drawing.locked === true) return
                // The manager's selection event opens the same floating settings UI
                // used when the user selects the drawing directly on the chart.
                this.manager?.select([drawing.id])
            })

            row.append(select, settings, visibility, remove)
            panel.append(row)
        }
    }

    async destroy(): Promise<void> {
        if (this.destroyed || this.stopping) return
        this.stopping = true
        window.dispatchEvent(new CustomEvent('trade:drawing-object-blur'))
        this.container.removeEventListener('dblclick', this.onDrawingDoubleClick, true)


        window.removeEventListener('trade:drawing-tool-select', this.onToolSelect)
        window.removeEventListener('trade:drawing-action', this.onDrawingAction)
        window.removeEventListener('trade:drawing-settings-dismiss', this.onDrawingSettingsDismiss)
        window.removeEventListener('trade:drawing-object-action', this.onDrawingObjectAction)
        window.removeEventListener('trade:drawing-select-region', this.onSelectRegion)
        window.removeEventListener('trade:drawing-delete-selected', this.onDeleteSelected)
        window.removeEventListener('keydown', this.onUndoRedoKey)
        window.removeEventListener('keydown', this.onCtrlDKey)
        this.container.removeEventListener('pointerdown', this.onContainerPointerDownForCtrl, true)
        this.container.removeEventListener('pointerup', this.onContainerPointerUpForCtrl, true)
        if (this.persistTimer !== null) {
            window.clearTimeout(this.persistTimer)
            this.persistTimer = null
        }
        if (this.historyTimer !== null) {
            window.clearTimeout(this.historyTimer)
            this.historyTimer = null
        }

        await this.persistAll()
        await this.persistQueue

        this.destroyed = true
        if (this.selectedPositionFrame !== null) {
            window.cancelAnimationFrame(this.selectedPositionFrame)
            this.selectedPositionFrame = null
        }
        if (this.selectedSettingsFrame !== null) {
            window.cancelAnimationFrame(this.selectedSettingsFrame)
            this.selectedSettingsFrame = null
        }
        for (const unsubscribe of this.unsubscribers.splice(0)) {
            try {
                unsubscribe()
            } catch { /* ignore cleanup errors */
            }
        }

        this.manager?.destroy()
        this.manager = null
        this.objectTree?.remove()
        this.objectTree = null

        if (this.changedContainerPosition) {
            this.container.style.position = this.originalContainerPosition
        }
    }
}
