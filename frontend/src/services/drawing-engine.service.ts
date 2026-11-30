import {
  DrawingManager,
  setDefaultStyleOverride,
  type Drawing,
  type DrawingKind,
  type MagnetMode,
} from 'lightweight-charts-drawing'

import type { IChartApi, ISeriesApi } from 'lightweight-charts'
import { getDrawingToolContentDefaults, getDrawingToolStyleDefaults, getPositionToolSettings, type DrawingSettingsForm } from './drawing-settings.service'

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

type NoticeLevel = 'info' | 'success' | 'warning' | 'error'
type Notify = (title: string, message: string, level?: NoticeLevel) => void

const TOOL_KIND_BY_ID: Record<string, DrawingKind> = {
  line: 'trend-line',
  segment: 'trend-line',
  trend_line: 'trend-line',
  ray: 'ray',
  horizontal_ray: 'horizontal-ray',
  horizontal_line: 'horizontal-line',
  vertical_line: 'vertical-line',
  cross_line: 'cross-line',
  measure: 'price-range',
  price_range: 'price-range',
  date_range: 'date-range',
  date_price_range: 'date-and-price-range',
  long_position: 'long-position',
  short_position: 'short-position',
  text: 'text',
}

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

const SUPPORTED_KINDS = new Set<string>([
  'trend-line', 'ray', 'info-line', 'extended-line', 'trend-angle',
  'horizontal-line', 'horizontal-ray', 'vertical-line', 'cross-line',
  'parallel-channel', 'regression-trend', 'flat-top-bottom',
  'disjoint-channel', 'pitchfork', 'schiff-pitchfork',
  'modified-schiff-pitchfork', 'inside-pitchfork', 'fib-retracement',
  'trend-based-fib-extension', 'fib-channel', 'fib-time-zone',
  'fib-speed-resistance-fan', 'trend-based-fib-time', 'fib-circles',
  'fib-spiral', 'fib-speed-resistance-arcs', 'fib-wedge', 'pitchfan',
  'gann-box', 'gann-square-fixed', 'gann-square', 'gann-fan',
  'xabcd-pattern', 'cypher-pattern', 'head-and-shoulders',
  'abcd-pattern', 'triangle-pattern', 'three-drives-pattern',
  'elliott-impulse', 'elliott-correction', 'elliott-triangle',
  'elliott-double-combo', 'elliott-triple-combo', 'cyclic-lines',
  'time-cycles', 'sine-line', 'long-position', 'short-position',
  'position-forecast', 'bar-pattern', 'ghost-feed', 'sector',
  'anchored-vwap', 'fixed-range-volume-profile',
  'anchored-volume-profile', 'price-range', 'date-range',
  'date-and-price-range', 'brush', 'highlighter', 'arrow-marker',
  'arrow', 'arrow-mark-up', 'arrow-mark-down', 'rectangle',
  'rotated-rectangle', 'path', 'circle', 'ellipse', 'polyline',
  'triangle', 'arc', 'curve', 'double-curve', 'text', 'note',
  'price-note', 'pin', 'table', 'callout', 'comment', 'price-label',
  'signpost', 'flag-mark', 'image', 'font-icon',
])

const ONE_POINT_KINDS = new Set<string>([
  'horizontal-line', 'horizontal-ray', 'vertical-line', 'cross-line',
  'arrow-mark-up', 'arrow-mark-down', 'price-label', 'flag-mark',
  'text', 'pin', 'comment', 'signpost', 'font-icon', 'table', 'image',
  'anchored-vwap', 'anchored-volume-profile',
])

function timeframeToInterval(timeframe: string): string {
  const values: Record<string, string> = {
    '1m': '1', '5m': '5', '15m': '15', '30m': '30',
    '1h': '60', '4h': '240', '8h': '480', '12h': '720',
    '1d': '1D', '1w': '1W', '1M': '1M',
  }
  return values[timeframe] ?? timeframe
}

function normalizeTime(value: any): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.floor(value > 10_000_000_000 ? value / 1000 : value)
  }

  if (typeof value === 'string') {
    const numeric = Number(value)
    if (Number.isFinite(numeric)) return normalizeTime(numeric)

    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null
  }

  if (
    value &&
    typeof value === 'object' &&
    'year' in value &&
    'month' in value &&
    'day' in value
  ) {
    return Math.floor(Date.UTC(value.year, value.month - 1, value.day) / 1000)
  }

  return null
}

function normalizeKind(rawToolId: string): DrawingKind | null {
  const direct = TOOL_KIND_BY_ID[rawToolId]
  if (direct) return direct

  const candidate = rawToolId.replace(/_/g, '-')
  return SUPPORTED_KINDS.has(candidate) ? candidate as DrawingKind : null
}

// function cloneJson<T>(value: T): T {
//   return JSON.parse(JSON.stringify(value)) as T
// }

export class DrawingEngineHost {
  private manager: DrawingManager | null = null
  private readonly serverIds = new Map<string, string>()
  private readonly serverSnapshots = new Map<string, string>()
  private readonly unsubscribers: Array<() => void> = []
  private readonly apiRoot = '/api/drawings'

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

    // Preserve the app's gold drawing colour while retaining the library's
    // per-tool factory defaults for the other style properties.
    setDefaultStyleOverride((kind) => ({
      color: '#f0b90b',
      width: 2,
      lineStyle: 'solid',
      ...getDrawingToolStyleDefaults(kind),
    }))

    // Register before DrawingManager so this capture listener gets the
    // selected-object double-click before its built-in text-edit listener.
    this.container.addEventListener('dblclick', this.onDrawingDoubleClick, true)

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
    window.addEventListener('trade:drawing-settings-apply', this.onDrawingSettingsApply)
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
    const updated: any = { ...drawing }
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

    this.manager.update({ ...drawing, style } as any)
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
          points: (drawing as any).points?.map((point: any) => ({ ...point })) ?? [],
          style: { ...(drawing as any).style ?? {} },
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
      const time = normalizeTime(point?.time)
      const price = Number(point?.price)
      const x = time === null ? null : this.chart.timeScale().timeToCoordinate(time as any)
      const y = Number.isFinite(price) ? this.series.priceToCoordinate(price) : null
      return x !== null && x !== undefined && y !== null
        ? [{ x: rect.left + x, y: rect.top + y }]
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
      { x: 0, y: 0 },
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
      action?: 'delete' | 'hide' | 'toggle-lock'
    }>).detail
    const drawingId = detail?.drawingId
    const action = detail?.action
    if (!drawingId || !action || !this.manager.selection().includes(drawingId)) return

    const drawing = this.manager.get(drawingId) as any
    if (!drawing) return

    switch (action) {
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
          points: drawing.points.map(point => ({ ...point })),
          style: { ...drawing.style },
          text: drawing.text ?? '',
          name: drawing.name ?? '',
        },
        position: this.getDrawingSettingsAnchor(drawing),
      },
    }))
  }

  private readonly onDrawingSettingsApply = (event: Event): void => {
    if (!this.manager) return

    const detail = (event as CustomEvent<{
      drawingId?: string
      values?: DrawingSettingsForm
    }>).detail
    if (!detail?.drawingId || !detail.values) return

    const drawing = this.manager.get(detail.drawingId)
    if (!drawing) {
      this.notify('تنظیمات ترسیم', 'این شکل دیگر روی چارت وجود ندارد.', 'warning')
      return
    }
    if (drawing.locked) {
      this.notify('ترسیم قفل‌شده', 'ابتدا قفل این شکل را باز کن.', 'warning')
      return
    }

    const values = detail.values
    const style: Drawing['style'] = {
      ...drawing.style,
      ...values.style,
    }

    // Copy dynamic level definitions so the edit is included in this single update.
    if (Array.isArray(values.style.levels)) {
      style.levels = values.style.levels.map(level => ({ ...level }))
    }
    if (Array.isArray(values.style.vLevels)) {
      style.vLevels = values.style.vLevels.map(level => ({ ...level }))
    }

    const textPatch = values.text.length > 0 || drawing.text !== undefined
      ? { text: values.text }
      : {}
    const trimmedName = values.name.trim()
    const namePatch = trimmedName.length > 0 || drawing.name !== undefined
      ? { name: trimmedName || undefined }
      : {}

    let updated: Drawing

    if (drawing.kind === 'long-position' || drawing.kind === 'short-position') {
      const isLong = drawing.kind === 'long-position'
      const entryPrice = values.entryPrice
      const stopPrice = values.stopPrice
      const targetPrice = values.targetPrice
      const validPrices = [entryPrice, stopPrice, targetPrice]
        .every(value => Number.isFinite(value) && value > 0)
      const validDirection = isLong
        ? stopPrice < entryPrice && targetPrice > entryPrice
        : targetPrice < entryPrice && stopPrice > entryPrice
      const validRisk = [
        values.accountSize,
        values.riskPercent,
        values.leverage,
        values.lotSize,
      ].every(value => Number.isFinite(value) && value > 0)
        && values.riskPercent <= 100

      if (!validPrices || !validDirection || !validRisk || drawing.points.length !== 2) {
        this.notify('تنظیمات موقعیت', 'قیمت ورود، حد سود، حد ضرر یا مقادیر ریسک معتبر نیستند.', 'warning')
        return
      }

      // Position drawings are placed with one click but store two price anchors.
      const points: typeof drawing.points = [
        { ...drawing.points[0], price: entryPrice },
        { ...drawing.points[1], price: entryPrice },
      ]

      // Stop and target are price offsets from the entry anchor.
      style.stopLevel = Math.abs(entryPrice - stopPrice)
      style.profitLevel = Math.abs(targetPrice - entryPrice)
      style.accountSize = values.accountSize
      style.riskPercent = values.riskPercent
      style.leverage = values.leverage
      style.lotSize = values.lotSize

      updated = {
        ...drawing,
        points,
        style,
        ...textPatch,
        ...namePatch,
      }
    } else {
      // Preserve the original point tuple for every non-position drawing.
      updated = {
        ...drawing,
        style,
        ...textPatch,
        ...namePatch,
      }
    }

    this.manager.update(updated)
    this.notify('تنظیمات ترسیم', 'تغییرات روی همین شکل اعمال و ذخیره شد.', 'success')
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
        headers: { Accept: 'application/json' },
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
        const rawPoints = Array.isArray(row.geometry?.points)
          ? row.geometry.points
          : []

        if (!kind || rawPoints.length === 0) {
          skipped += 1
          continue
        }

        const points = rawPoints
          .map((point: any) => ({
            time: normalizeTime(point?.time),
            price: Number(point?.price),
          }))
          .filter((point: any) =>
            point.time !== null && Number.isFinite(point.price),
          )

        const storedExtraPoints = Array.isArray(row.geometry?.legacyExtraPoints)
          ? row.geometry.legacyExtraPoints
              .map((point: any) => ({
                time: normalizeTime(point?.time),
                price: Number(point?.price),
              }))
              .filter((point: any) =>
                point.time !== null && Number.isFinite(point.price),
              )
          : []

        const pointLimit = ONE_POINT_KINDS.has(kind) ? 1 : 2
        if (points.length < pointLimit) {
          skipped += 1
          continue
        }

        const geometryExtras = { ...(row.geometry ?? {}) }
        delete geometryExtras.points
        delete geometryExtras.version
        delete geometryExtras.text
        delete geometryExtras.glyph
        delete geometryExtras.legacyExtraPoints

        const loadedDrawing: Record<string, any> = {
          kind,
          points: points.slice(0, pointLimit),
          hidden: row.is_visible === false,
          locked: row.is_locked === true,
          legacyToolId: row.tool_id,
          legacyExtraPoints: [
            ...points.slice(pointLimit),
            ...storedExtraPoints,
          ],
          legacyGeometryExtras: geometryExtras,
        }

        if (row.style && typeof row.style === 'object' && Object.keys(row.style).length) {
          loadedDrawing.style = row.style
        }
        if (row.geometry?.text !== undefined) loadedDrawing.text = row.geometry.text
        if (row.geometry?.glyph !== undefined) loadedDrawing.glyph = row.geometry.glyph
        if (row.geometry?.name !== undefined) loadedDrawing.name = row.geometry.name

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

  private toApiPayload(drawing: any, zIndex: number): Record<string, any> {
    const market = this.getMarket()
    const points = (Array.isArray(drawing.points) ? drawing.points : [])
      .map((point: any) => ({
        time: normalizeTime(point.time),
        price: Number(point.price),
      }))
      .filter((point: any) => point.time !== null && Number.isFinite(point.price))

    const geometry: Record<string, any> = {
      ...(drawing.legacyGeometryExtras ?? {}),
      version: 1,
      points,
    }

    if (Array.isArray(drawing.legacyExtraPoints) && drawing.legacyExtraPoints.length) {
      geometry.legacyExtraPoints = drawing.legacyExtraPoints
    }
    if (drawing.text !== undefined) geometry.text = drawing.text
    if (drawing.glyph !== undefined) geometry.glyph = drawing.glyph
    if (drawing.name !== undefined) geometry.name = drawing.name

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

    const drawings = [...this.manager.drawings()] as any[]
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

    for (let index = 0; index < drawings.length; index += 1) {
      const drawing = drawings[index]
      const body = this.toApiPayload(drawing, index)
      const serverId = this.serverIds.get(drawing.id)

      const serializedBody = JSON.stringify(body)

      if (serverId) {
        if (this.serverSnapshots.get(drawing.id) === serializedBody) continue

        const previousBody = this.serverSnapshots.get(drawing.id)
          ? JSON.parse(this.serverSnapshots.get(drawing.id) as string)
          : null

        let patchBody: Record<string, any> = {
          geometry: body.geometry,
          style: body.style,
          is_visible: body.is_visible,
          is_locked: body.is_locked,
          z_index: body.z_index,
        }

        if (drawing.locked === true && previousBody) {
          const onlyVisibilityChanged =
            JSON.stringify(previousBody.geometry) === JSON.stringify(body.geometry) &&
            JSON.stringify(previousBody.style) === JSON.stringify(body.style) &&
            previousBody.z_index === body.z_index &&
            previousBody.is_locked === body.is_locked

          if (!onlyVisibilityChanged) {
            this.notify(
              'ترسیم قفل‌شده',
              'تغییر ترسیم قفل‌شده ذخیره نشد.',
              'warning',
            )
            continue
          }

          patchBody = { is_visible: body.is_visible }
        } else if (previousBody?.is_locked === true && body.is_locked === false) {
          patchBody = { is_locked: false }
        }

        const response = await fetch(
          `${this.apiRoot}/${encodeURIComponent(serverId)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchBody),
          },
        )

        if (response.ok) {
          this.serverSnapshots.set(drawing.id, serializedBody)
          continue
        }
        if (response.status !== 404) {
          throw new Error(`ذخیره تغییرات ترسیم ناموفق بود (${response.status})`)
        }

        this.serverIds.delete(drawing.id)
        this.serverSnapshots.delete(drawing.id)
      }

      const createResponse = await fetch(this.apiRoot, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!createResponse.ok) {
        throw new Error(`ذخیره ترسیم جدید ناموفق بود (${createResponse.status})`)
      }

      const saved = await createResponse.json() as { id?: string }
      if (!saved.id) throw new Error('پاسخ سرور شناسه ترسیم جدید را ندارد.')
      this.serverIds.set(drawing.id, String(saved.id))
      this.serverSnapshots.set(drawing.id, serializedBody)
    }
  }

  private persistAll(): Promise<void> {
    if (!this.manager || this.destroyed) return Promise.resolve()

    const job = this.persistQueue.then(() => this.persistSnapshot())
    this.persistQueue = job.catch(error => {
      this.notify(
        'ذخیره ترسیم‌ها',
        error instanceof Error ? error.message : 'ذخیره ترسیم‌ها ناموفق بود.',
        'error',
      )
    })

    return this.persistQueue
  }

  private editText(drawing: Drawing): void {
    const current = (drawing as any).text ?? ''
    const next = window.prompt('متن ترسیم را وارد کن:', current)
    if (next === null || !this.manager) return

    this.manager.update({ ...drawing, text: next } as any)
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
    window.removeEventListener('trade:drawing-settings-apply', this.onDrawingSettingsApply)
    window.removeEventListener('trade:drawing-settings-dismiss', this.onDrawingSettingsDismiss)
    window.removeEventListener('trade:drawing-object-action', this.onDrawingObjectAction)
    window.removeEventListener('keydown', this.onUndoRedoKey)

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
      try { unsubscribe() } catch { /* ignore cleanup errors */ }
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
