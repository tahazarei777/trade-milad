const TOOLS = [
  ['line', 'خط', '╱', 2],
  ['segment', 'پاره‌خط', '／', 2],
  ['measure', 'اندازه‌گیری', '↔', 2],
  ['long_position', 'پوزیشن خرید', '↗', 3],
  ['short_position', 'پوزیشن فروش', '↘', 3],
  ['price_range', 'محدوده قیمت', '▱', 2],
  ['date_range', 'محدوده زمانی', '▥', 2],
  ['date_price_range', 'محدوده زمان و قیمت', '▧', 2],
  ['trend_line', 'خط روند', '／', 2],
  ['ray', 'نیم‌خط', '⇢', 2],
  ['horizontal_ray', 'نیم‌خط افقی', '⟶', 1],
  ['horizontal_line', 'خط افقی', '―', 1],
  ['cross_line', 'خط متقاطع', '＋', 1],
  ['vertical_line', 'خط عمودی', '│', 1],
  ['text', 'متن', 'T', 1],
]

const DEFAULT_STYLE = {
  color: '#f0b90b',
  width: 2,
  lineStyle: 'solid',
  fill: 'rgba(240, 185, 11, 0.12)',
  fontSize: 13,
}

const clone = value => JSON.parse(JSON.stringify(value))
const finite = value => typeof value === 'number' && Number.isFinite(value)
const cleanups = new WeakMap()

function normalizeTime(value) {
  if (typeof value === 'number') return value > 10_000_000_000 ? Math.floor(value / 1000) : Math.floor(value)
  if (value && typeof value === 'object' && 'year' in value) {
    return Math.floor(Date.UTC(value.year, value.month - 1, value.day) / 1000)
  }
  return null
}

function createElement(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

export default {
  activate(context) {
    const { chart, series, container, market, notify } = context
    let destroyed = false
    let activeTool = null
    let selectedId = null
    let drawings = []
    let pendingPoints = []
    let previewPoint = null
    let moving = null
    let raf = 0
    const timers = new Map()
    const dirty = new Set()

    const canvas = createElement('canvas', 'trade-drawing-canvas')
    const ctx = canvas.getContext('2d')
    const toolbar = createElement('div', 'trade-drawing-toolbar')
    const header = createElement('div', 'trade-drawing-header', 'ابزارهای رسم')
    const modeRow = createElement('div', 'trade-drawing-modes')
    const toolGrid = createElement('div', 'trade-drawing-grid')
    const footer = createElement('div', 'trade-drawing-footer')
    const status = createElement('span', 'trade-drawing-status', 'ذخیره خودکار فعال است')
    const deleteButton = createElement('button', 'trade-drawing-action', 'حذف انتخاب')
    const cancelButton = createElement('button', 'trade-drawing-action', 'لغو ابزار')
    const cursorButton = createElement('button', 'trade-drawing-mode active', 'اشاره‌گر')
    const selectButton = createElement('button', 'trade-drawing-mode', 'انتخاب')
    const drawModeButton = createElement('button', 'trade-drawing-mode', 'رسم')
    let mode = 'cursor'

    toolbar.append(header, modeRow, toolGrid, footer)
    modeRow.append(cursorButton, selectButton, drawModeButton)
    footer.append(status, deleteButton, cancelButton)
    container.append(canvas, toolbar)

    const styleElement = document.createElement('style')
    styleElement.textContent = `
      .trade-drawing-canvas{position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:auto;touch-action:none;}
      .trade-drawing-toolbar{position:absolute;top:48px;left:10px;z-index:20;width:224px;padding:10px;background:#1e222d;border:1px solid #363a45;border-radius:8px;box-shadow:0 8px 28px #0008;color:#d1d4dc;font:12px Arial,sans-serif;user-select:none;}
      .trade-drawing-header{font-size:13px;font-weight:700;padding:2px 3px 9px;border-bottom:1px solid #363a45;margin-bottom:8px;}
      .trade-drawing-modes{display:flex;gap:6px;margin-bottom:8px;}
      .trade-drawing-mode,.trade-drawing-action{background:#2a2e39;border:1px solid #434651;color:#d1d4dc;border-radius:4px;padding:6px 8px;cursor:pointer;font-size:11px;}
      .trade-drawing-mode{flex:1}.trade-drawing-mode.active{border-color:#2962ff;color:#8db4ff;background:#172b50;}
      .trade-drawing-grid{display:grid;grid-template-columns:1fr 1fr;gap:5px;max-height:310px;overflow:auto;}
      .trade-drawing-tool{display:flex;align-items:center;gap:7px;text-align:left;background:#252a36;border:1px solid transparent;border-radius:4px;color:#d1d4dc;padding:7px 6px;cursor:pointer;font-size:11px;min-width:0;}
      .trade-drawing-tool span:first-child{width:18px;text-align:center;color:#f0b90b;font-size:15px}.trade-drawing-tool.active{background:#172b50;border-color:#2962ff;color:#fff;}
      .trade-drawing-footer{display:flex;align-items:center;gap:5px;flex-wrap:wrap;border-top:1px solid #363a45;margin-top:8px;padding-top:8px;}
      .trade-drawing-status{font-size:10px;color:#8b909e;width:100%;padding:0 2px 3px;}
      .trade-drawing-action{flex:1}.trade-drawing-action:hover,.trade-drawing-tool:hover,.trade-drawing-mode:hover{border-color:#667085;}
    `
    container.append(styleElement)

    const toolButtons = new Map()
    for (const [id, title, icon] of TOOLS) {
      const button = createElement('button', 'trade-drawing-tool')
      button.type = 'button'
      button.title = title
      const symbol = createElement('span', '', icon)
      const label = createElement('span', '', title)
      button.append(symbol, label)
      button.addEventListener('click', () => chooseTool(id))
      toolGrid.append(button)
      toolButtons.set(id, button)
    }

    function setStatus(message) { status.textContent = message }
    function scheduleRender() {
      if (raf) return
      raf = requestAnimationFrame(() => { raf = 0; render() })
    }

    function setMode(nextMode) {
      mode = nextMode
      cursorButton.classList.toggle('active', mode === 'cursor')
      selectButton.classList.toggle('active', mode === 'select')
      drawModeButton.classList.toggle('active', mode === 'draw')
      canvas.style.pointerEvents = mode === 'select' || (mode === 'draw' && activeTool) ? 'auto' : 'none'
      canvas.style.cursor = mode === 'select' ? 'default' : 'crosshair'
    }

    function chooseTool(id) {
      activeTool = id
      pendingPoints = []
      previewPoint = null
      selectedId = null
      setMode('draw')
      for (const [toolId, button] of toolButtons) button.classList.toggle('active', toolId === id)
      setStatus(`${TOOLS.find(item => item[0] === id)?.[1] || id}: نقطه${TOOLS.find(item => item[0] === id)?.[3] > 1 ? '‌های ترسیم را مشخص کنید' : ' را انتخاب کنید'}`)
      scheduleRender()
    }

    function pointAt(event) {
      const rect = canvas.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      if (x < 0 || y < 0 || x > chart.timeScale().width() || y > rect.height) return null
      const time = normalizeTime(chart.timeScale().coordinateToTime(x))
      const price = series.coordinateToPrice(y)
      if (!finite(time) || !finite(price)) return null
      return { time, price }
    }

    function xy(point) {
      if (!point) return null
      const time = chart.timeScale().timeToCoordinate(point.time)
      const price = series.priceToCoordinate(point.price)
      if (time === null || price === null || !finite(time) || !finite(price)) return null
      return { x: time, y: price }
    }

    function resizeCanvas() {
      const rect = container.getBoundingClientRect()
      const ratio = Math.max(1, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(rect.width * ratio))
      canvas.height = Math.max(1, Math.round(rect.height * ratio))
      canvas.style.width = `${rect.width}px`
      canvas.style.height = `${rect.height}px`
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      scheduleRender()
    }

    function drawLine(a, b, style, extend = 'none') {
      if (!a || !b) return
      let x1 = a.x, y1 = a.y, x2 = b.x, y2 = b.y
      const width = chart.timeScale().width()
      const height = container.clientHeight
      if (extend === 'right' && Math.abs(x2 - x1) > 0.001) {
        const slope = (y2 - y1) / (x2 - x1)
        y2 = y1 + slope * (width - x1); x2 = width
      } else if (extend === 'both' && Math.abs(x2 - x1) > 0.001) {
        const slope = (y2 - y1) / (x2 - x1)
        y1 -= slope * x1; x2 = width; y2 = y1 + slope * width
      }
      ctx.save()
      ctx.strokeStyle = style.color || DEFAULT_STYLE.color
      ctx.lineWidth = style.width || DEFAULT_STYLE.width
      ctx.setLineDash(style.lineStyle === 'dashed' ? [7, 5] : style.lineStyle === 'dotted' ? [2, 4] : [])
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke()
      ctx.restore()
      return { width, height }
    }

    function drawRect(a, b, style, fill = true) {
      if (!a || !b) return
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
      const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
      ctx.save(); ctx.strokeStyle = style.color || DEFAULT_STYLE.color; ctx.lineWidth = style.width || 1
      if (fill) { ctx.fillStyle = style.fill || DEFAULT_STYLE.fill; ctx.fillRect(x, y, w, h) }
      ctx.strokeRect(x, y, w, h); ctx.restore()
    }

    function drawLabel(text, x, y, color) {
      ctx.save(); ctx.font = '11px Arial'; ctx.fillStyle = color || '#d1d4dc'
      ctx.shadowColor = '#131722'; ctx.shadowBlur = 4; ctx.fillText(text, x + 7, y - 7); ctx.restore()
    }

    function renderOne(item, preview = false) {
      if (!item.is_visible) return
      const points = item.geometry.points || []
      const shownPoints = preview && previewPoint ? [...points, previewPoint] : points
      const p = shownPoints.map(xy)
      const style = { ...DEFAULT_STYLE, ...(item.style || {}) }
      const id = item.localId || item.id
      if (id === selectedId) {
        for (const point of p) if (point) { ctx.beginPath(); ctx.fillStyle = '#ffffff'; ctx.arc(point.x, point.y, 4, 0, Math.PI * 2); ctx.fill() }
      }
      switch (item.tool_id) {
        case 'horizontal_line':
          if (p[0]) drawLine({ x: 0, y: p[0].y }, { x: chart.timeScale().width(), y: p[0].y }, style)
          break
        case 'vertical_line':
          if (p[0]) drawLine({ x: p[0].x, y: 0 }, { x: p[0].x, y: container.clientHeight }, style)
          break
        case 'cross_line':
          if (p[0]) { drawLine({ x: 0, y: p[0].y }, { x: chart.timeScale().width(), y: p[0].y }, style); drawLine({ x: p[0].x, y: 0 }, { x: p[0].x, y: container.clientHeight }, style) }
          break
        case 'horizontal_ray':
          if (p[0]) drawLine(p[0], { x: chart.timeScale().width(), y: p[0].y }, style)
          break
        case 'line':
          if (p.length >= 2) drawLine(p[0], p[1], style, 'both')
          break
        case 'ray':
          if (p.length >= 2) drawLine(p[0], p[1], style, 'right')
          break
        case 'segment': case 'trend_line':
          if (p.length >= 2) drawLine(p[0], p[1], style)
          break
        case 'measure':
          if (p.length >= 2) {
            drawLine(p[0], p[1], style)
            const delta = shownPoints[1].price - shownPoints[0].price
            const percent = shownPoints[0].price ? delta / shownPoints[0].price * 100 : 0
            drawLabel(`${delta >= 0 ? '+' : ''}${delta.toPrecision(6)} (${percent.toFixed(2)}%)`, p[1].x, p[1].y, style.color)
          }
          break
        case 'price_range':
          if (p.length >= 2) { drawRect({ x: p[0].x, y: p[1].y }, { x: p[1].x, y: p[0].y }, style); drawLabel(`${Math.abs(shownPoints[1].price - shownPoints[0].price).toPrecision(6)}`, p[1].x, p[1].y, style.color) }
          break
        case 'date_range':
          if (p.length >= 2) {
            const x = Math.min(p[0].x, p[1].x), w = Math.abs(p[1].x - p[0].x)
            ctx.save(); ctx.fillStyle = style.fill; ctx.fillRect(x, 0, w, container.clientHeight); ctx.strokeStyle = style.color; ctx.strokeRect(x, 0, w, container.clientHeight); ctx.restore()
          }
          break
        case 'date_price_range':
          if (p.length >= 2) drawRect(p[0], p[1], style)
          break
        case 'long_position': case 'short_position':
          if (p.length >= 3) {
            const entry = p[0], stop = p[1], target = p[2]
            const left = Math.min(entry.x, target.x), width = Math.max(12, Math.abs(target.x - entry.x))
            const profitTop = Math.min(entry.y, target.y), profitHeight = Math.abs(entry.y - target.y)
            const riskTop = Math.min(entry.y, stop.y), riskHeight = Math.abs(entry.y - stop.y)
            ctx.save(); ctx.fillStyle = item.tool_id === 'long_position' ? 'rgba(38,166,154,.20)' : 'rgba(239,83,80,.20)'
            ctx.fillRect(left, profitTop, width, profitHeight); ctx.fillStyle = 'rgba(239,83,80,.18)'; ctx.fillRect(left, riskTop, width, riskHeight)
            ctx.strokeStyle = style.color; ctx.strokeRect(left, Math.min(profitTop, riskTop), width, Math.max(profitTop + profitHeight, riskTop + riskHeight) - Math.min(profitTop, riskTop)); ctx.restore()
            drawLabel(item.tool_id === 'long_position' ? 'LONG' : 'SHORT', left, Math.min(profitTop, riskTop), style.color)
          }
          break
        case 'text':
          if (p[0]) { ctx.save(); ctx.font = `${style.fontSize || 13}px Arial`; ctx.fillStyle = style.color; ctx.fillText(item.geometry.text || 'متن', p[0].x, p[0].y); ctx.restore() }
          break
      }
    }

    function render() {
      if (!ctx || destroyed) return
      const width = container.clientWidth, height = container.clientHeight
      ctx.clearRect(0, 0, width, height)
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, chart.timeScale().width(), height); ctx.clip()
      for (const item of drawings) renderOne(item)
      if (activeTool && pendingPoints.length) {
        const preview = { localId: '__preview__', tool_id: activeTool, geometry: { points: [...pendingPoints] }, style: DEFAULT_STYLE, is_visible: true }
        renderOne(preview, true)
      }
      ctx.restore()
    }

    function toApiDrawing(item) {
      return {
        exchange: market.exchange,
        symbol: market.symbol,
        timeframe: market.timeframe,
        tool_id: item.tool_id,
        geometry: item.geometry,
        style: item.style || DEFAULT_STYLE,
        is_visible: item.is_visible !== false,
        is_locked: item.is_locked === true,
        z_index: item.z_index || 0,
      }
    }

    async function persist(item) {
      if (destroyed || item.is_locked) return
      const key = item.localId
      if (item.saving) { dirty.add(key); return }
      item.saving = true
      dirty.delete(key)
      try {
        const isNew = !item.id
        const response = await fetch(isNew ? '/api/drawings' : `/api/drawings/${item.id}`, {
          method: isNew ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(isNew ? toApiDrawing(item) : { geometry: item.geometry, style: item.style, is_visible: item.is_visible, is_locked: item.is_locked, z_index: item.z_index }),
        })
        if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
        if (isNew) {
          const saved = await response.json()
          item.id = saved.id
          item.created_at = saved.created_at
          item.updated_at = saved.updated_at
        }
        setStatus('همه تغییرات ذخیره شد')
      } catch (error) {
        console.error('[drawing-tools] save failed', error)
        setStatus('خطا در ذخیره؛ تغییرات محلی باقی ماند')
        notify('ابزارهای رسم', 'ذخیره ترسیم ناموفق بود. اتصال بک‌اند را بررسی کنید.', 'error')
      } finally {
        item.saving = false
        if (dirty.has(key)) scheduleSave(item)
      }
    }

    function scheduleSave(item) {
      if (item.is_locked) return
      dirty.add(item.localId)
      if (timers.has(item.localId)) clearTimeout(timers.get(item.localId))
      timers.set(item.localId, setTimeout(() => {
        timers.delete(item.localId)
        dirty.delete(item.localId)
        void persist(item)
      }, 600))
      setStatus('تغییرات در صف ذخیره…')
    }

    async function loadDrawings() {
      setStatus('در حال بارگذاری ترسیم‌ها…')
      const query = new URLSearchParams({ exchange: market.exchange, symbol: market.symbol, timeframe: market.timeframe })
      try {
        const response = await fetch(`/api/drawings?${query}`)
        if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
        const payload = await response.json()
        drawings = (payload.drawings || []).map(item => ({ ...item, localId: item.id }))
        setStatus(`${drawings.length} ترسیم بارگذاری شد · ذخیره خودکار`)
        scheduleRender()
      } catch (error) {
        console.error('[drawing-tools] load failed', error)
        setStatus('بارگذاری ترسیم‌ها ناموفق بود')
        notify('ابزارهای رسم', 'دریافت ترسیم‌ها از سرور ناموفق بود.', 'error')
      }
    }

    function finishDrawing(points) {
      const [toolId, , , required] = TOOLS.find(item => item[0] === activeTool) || []
      if (!toolId || points.length < required) return
      let text = undefined
      if (toolId === 'text') {
        text = window.prompt('متن موردنظر را وارد کنید:')
        if (!text) { pendingPoints = []; previewPoint = null; scheduleRender(); return }
      }
      const item = {
        localId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        tool_id: toolId,
        geometry: { points: clone(points), ...(text ? { text } : {}) },
        style: { ...DEFAULT_STYLE }, is_visible: true, is_locked: false, z_index: drawings.length,
      }
      drawings.push(item)
      pendingPoints = []; previewPoint = null; activeTool = null
      for (const button of toolButtons.values()) button.classList.remove('active')
      setMode('select')
      selectedId = item.localId
      scheduleSave(item)
      scheduleRender()
    }

    function findAnchor(point) {
      let best = null, bestDistance = 12
      for (const item of drawings) {
        if (!item.is_visible || item.is_locked) continue
        for (let index = 0; index < (item.geometry.points || []).length; index++) {
          const pixel = xy(item.geometry.points[index])
          if (!pixel) continue
          const distance = Math.hypot(pixel.x - point.x, pixel.y - point.y)
          if (distance < bestDistance) { bestDistance = distance; best = { item, index } }
        }
      }
      return best
    }

    function onPointerDown(event) {
      if (mode === 'select') {
        const point = pointAt(event)
        if (!point) return
        const hit = findAnchor(point)
        selectedId = hit?.item.localId || null
        if (hit) {
          moving = { item: hit.item, start: point, original: clone(hit.item.geometry), anchorIndex: hit.index }
          canvas.setPointerCapture(event.pointerId)
        }
        scheduleRender()
        return
      }
      if (!activeTool) return
      const point = pointAt(event)
      if (!point) return
      moving = { drawingPoint: point, pointerId: event.pointerId }
      canvas.setPointerCapture(event.pointerId)
    }

    function onPointerMove(event) {
      const point = pointAt(event)
      if (!point) return
      if (moving?.item) {
        const timeDelta = point.time - moving.start.time
        const priceDelta = point.price - moving.start.price
        moving.item.geometry = {
          ...clone(moving.original),
          points: moving.original.points.map(anchor => ({ time: anchor.time + timeDelta, price: anchor.price + priceDelta })),
        }
        scheduleRender()
        return
      }
      if (moving?.drawingPoint) {
        previewPoint = point
        scheduleRender()
      }
    }

    function onPointerUp(event) {
      if (moving?.item) {
        const item = moving.item
        moving = null
        scheduleSave(item)
        scheduleRender()
        return
      }
      if (!moving?.drawingPoint) return
      const point = pointAt(event) || moving.drawingPoint
      moving = null
      const required = TOOLS.find(item => item[0] === activeTool)?.[3] || 1
      if (required === 1) finishDrawing([point])
      else {
        pendingPoints = [...pendingPoints, point]
        previewPoint = null
        if (pendingPoints.length >= required) finishDrawing(pendingPoints)
        else setStatus(`نقطه ${pendingPoints.length + 1} از ${required} را انتخاب کنید`)
      }
      scheduleRender()
    }

    async function deleteSelected() {
      const item = drawings.find(entry => entry.localId === selectedId)
      if (!item) return
      if (item.is_locked) { notify('ترسیم قفل است', 'ابتدا قفل ترسیم را باز کنید.', 'warning'); return }
      if (timers.has(item.localId)) { clearTimeout(timers.get(item.localId)); timers.delete(item.localId) }
      if (item.id) {
        try {
          const response = await fetch(`/api/drawings/${item.id}`, { method: 'DELETE' })
          if (!response.ok && response.status !== 404) throw new Error(await response.text())
        } catch (error) {
          console.error('[drawing-tools] delete failed', error)
          notify('ابزارهای رسم', 'حذف ترسیم از سرور ناموفق بود.', 'error')
          return
        }
      }
      drawings = drawings.filter(entry => entry.localId !== selectedId)
      selectedId = null
      scheduleRender()
    }

    function onKeyDown(event) {
      if (event.key === 'Escape') { pendingPoints = []; previewPoint = null; activeTool = null; setMode('select'); for (const button of toolButtons.values()) button.classList.remove('active'); scheduleRender() }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) void deleteSelected()
    }

    cursorButton.addEventListener('click', () => { activeTool = null; pendingPoints = []; setMode('cursor'); for (const button of toolButtons.values()) button.classList.remove('active'); scheduleRender() })
    selectButton.addEventListener('click', () => { activeTool = null; pendingPoints = []; setMode('select'); for (const button of toolButtons.values()) button.classList.remove('active'); scheduleRender() })
    drawModeButton.addEventListener('click', () => { if (activeTool) setMode('draw') })
    deleteButton.addEventListener('click', () => void deleteSelected())
    cancelButton.addEventListener('click', () => { activeTool = null; pendingPoints = []; previewPoint = null; setMode('select'); for (const button of toolButtons.values()) button.classList.remove('active'); scheduleRender() })
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerUp)
    chart.timeScale().subscribeVisibleLogicalRangeChange(scheduleRender)
    chart.subscribeCrosshairMove(scheduleRender)
    const resizeObserver = new ResizeObserver(resizeCanvas)
    resizeObserver.observe(container)
    window.addEventListener('resize', resizeCanvas)
    window.addEventListener('keydown', onKeyDown)
    resizeCanvas()
    void loadDrawings()

    let cleanupPromise = null
    const cleanup = () => {
      if (cleanupPromise) return cleanupPromise
      cleanupPromise = (async () => {
        for (const timer of timers.values()) clearTimeout(timer)
        timers.clear()
        const writes = drawings
          .filter(item => dirty.has(item.localId) && !item.is_locked)
          .map(item => persist(item))
        await Promise.all(writes)
        destroyed = true
        resizeObserver.disconnect()
        window.removeEventListener('resize', resizeCanvas)
        window.removeEventListener('keydown', onKeyDown)
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(scheduleRender)
        chart.unsubscribeCrosshairMove(scheduleRender)
        canvas.removeEventListener('pointerdown', onPointerDown)
        canvas.removeEventListener('pointermove', onPointerMove)
        canvas.removeEventListener('pointerup', onPointerUp)
        canvas.removeEventListener('pointercancel', onPointerUp)
        canvas.remove()
        toolbar.remove()
        styleElement.remove()
        if (raf) cancelAnimationFrame(raf)
      })()
      return cleanupPromise
    }
    cleanups.set(context, cleanup)
    context.onDispose(() => { void cleanup() })
  },

  deactivate(context) {
    return cleanups.get(context)?.()
  },
}
