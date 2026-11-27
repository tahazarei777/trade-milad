const VERSION = '2.0.0'
const STORAGE_KEY = 'trade-milad:drawing-tools:preferences:v2'
const DEFAULT_STYLE = {
  color: '#f0b90b',
  width: 2,
  lineStyle: 'solid',
  fill: 'rgba(240,185,11,0.12)',
  fontSize: 14,
  opacity: 1,
}
const TOOLS = [
  { id: 'line', label: 'خط', icon: '／', group: 'lines', points: 2, hint: 'دو نقطه برای تعیین خط' },
  { id: 'segment', label: 'پاره‌خط', icon: '╱', group: 'lines', points: 2, hint: 'نقطه شروع و پایان' },
  { id: 'trend_line', label: 'خط روند', icon: '⌁', group: 'lines', points: 2, hint: 'دو نقطه روی روند' },
  { id: 'ray', label: 'نیم‌خط', icon: '↗', group: 'lines', points: 2, hint: 'نقطه شروع و جهت نیم‌خط' },
  { id: 'horizontal_ray', label: 'نیم‌خط افقی', icon: '⟶', group: 'lines', points: 1, hint: 'یک قیمت و نقطه شروع' },
  { id: 'horizontal_line', label: 'خط افقی', icon: '―', group: 'lines', points: 1, hint: 'یک سطح قیمت' },
  { id: 'vertical_line', label: 'خط عمودی', icon: '│', group: 'lines', points: 1, hint: 'یک زمان روی محور افقی' },
  { id: 'cross_line', label: 'خط متقاطع', icon: '＋', group: 'lines', points: 1, hint: 'یک نقطه تقاطع' },
  { id: 'measure', label: 'اندازه‌گیری', icon: '↔', group: 'measure', points: 2, hint: 'دو نقطه برای سنجش تغییر' },
  { id: 'price_range', label: 'محدوده قیمت', icon: '↕', group: 'measure', points: 2, hint: 'دو سطح قیمت' },
  { id: 'date_range', label: 'محدوده زمانی', icon: '↔', group: 'measure', points: 2, hint: 'زمان شروع و پایان' },
  { id: 'date_price_range', label: 'محدوده زمان و قیمت', icon: '▧', group: 'measure', points: 2, hint: 'دو گوشه مستطیل' },
  { id: 'long_position', label: 'موقعیت خرید (Long)', icon: '🟢', group: 'positions', points: 3, hint: 'ورود، حد ضرر، هدف' },
  { id: 'short_position', label: 'موقعیت فروش (Short)', icon: '🔴', group: 'positions', points: 3, hint: 'ورود، حد ضرر، هدف' },
  { id: 'text', label: 'متن', icon: 'T', group: 'annotation', points: 1, hint: 'محل قرارگیری متن' },
]
const GROUPS = [
  { id: 'cursor', label: 'نشانگر', icon: '↖', tools: [] },
  { id: 'favorites', label: 'علاقه‌مندی‌ها', icon: '★', tools: [] },
  { id: 'lines', label: 'خطوط و روندها', icon: '／', tools: TOOLS.filter(t => t.group === 'lines') },
  { id: 'measure', label: 'اندازه‌گیری', icon: '↔', tools: TOOLS.filter(t => t.group === 'measure') },
  { id: 'positions', label: 'موقعیت‌های معاملاتی', icon: '▤', tools: TOOLS.filter(t => t.group === 'positions') },
  { id: 'annotation', label: 'یادداشت‌گذاری', icon: 'T', tools: TOOLS.filter(t => t.group === 'annotation') },
]
const clone = value => JSON.parse(JSON.stringify(value))
const finite = value => typeof value === 'number' && Number.isFinite(value)
const toolById = id => TOOLS.find(tool => tool.id === id)
const distanceToSegment = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y
  const length = dx * dx + dy * dy
  if (!length) return Math.hypot(p.x - a.x, p.y - a.y)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
const formatPrice = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 8 })

function loadPreferences() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter(id => toolById(id)) : ['trend_line', 'horizontal_line', 'measure'],
      magnet: ['off', 'weak', 'strong'].includes(parsed.magnet) ? parsed.magnet : 'off',
      keepDrawing: parsed.keepDrawing === true,
      treeOpen: parsed.treeOpen === true,
    }
  } catch {
    return { favorites: ['trend_line', 'horizontal_line', 'measure'], magnet: 'off', keepDrawing: false, treeOpen: false }
  }
}

function savePreferences(preferences) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences)) } catch { /* private mode */ }
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function iconButton(title, icon, className = 'dt-icon-button') {
  const button = makeElement('button', className, icon)
  button.type = 'button'
  button.title = title
  button.setAttribute('aria-label', title)
  return button
}

export default {
  activate(context) {
    const { chart, series, container, market, notify, logger } = context
    if (!chart || !series || !container) throw new Error('Drawing Tools requires an active chart')

    const preferences = loadPreferences()
    let drawings = []
    let activeTool = null
    let activeGroup = null
    let selectedId = null
    let pendingPoints = []
    let previewPoint = null
    let pointerState = null
    let magnet = preferences.magnet
    let keepDrawing = preferences.keepDrawing
    let treeOpen = preferences.treeOpen
    let destroyed = false
    let rafId = 0
    let history = []
    let historyIndex = -1
    let suppressHistory = false
    let loadSequence = 0
    const saveTimers = new Map()
    const saving = new Map()
    const queuedSnapshots = new Map()
    const listeners = []
    const cleanupCallbacks = []

    const ui = makeElement('div', 'dt-ui')
    const canvas = makeElement('canvas', 'dt-canvas')
    const rail = makeElement('div', 'dt-rail')
    const flyout = makeElement('section', 'dt-flyout')
    const floating = makeElement('div', 'dt-floating')
    const tree = makeElement('aside', 'dt-tree')
    const contextMenu = makeElement('div', 'dt-context-menu')
    const toast = makeElement('div', 'dt-toast')
    const ctx = canvas.getContext('2d')
    ui.append(canvas, rail, flyout, floating, tree, contextMenu, toast)
    container.append(ui)

    const styleTag = makeElement('style', 'dt-style')
    styleTag.textContent = `
      .dt-ui{position:absolute;inset:0;z-index:30;pointer-events:none;direction:ltr;font:12px Inter,Arial,sans-serif;color:#d1d4dc;}
      .dt-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}
      .dt-rail{position:absolute;left:8px;top:54px;bottom:10px;width:44px;display:flex;flex-direction:column;align-items:center;gap:4px;padding:5px 3px;background:#171b26f2;border:1px solid #303642;border-radius:8px;box-shadow:0 5px 18px #0007;pointer-events:auto;backdrop-filter:blur(8px);}
      .dt-rail-button{width:36px;height:36px;display:grid;place-items:center;border:1px solid transparent;border-radius:5px;background:transparent;color:#aeb4c0;font-size:18px;cursor:pointer;position:relative;}
      .dt-rail-button:hover{background:#292f3d;color:#fff}.dt-rail-button.active{background:#223557;border-color:#416aa5;color:#e9f1ff}.dt-rail-button.has-flyout:after{content:'›';position:absolute;right:2px;bottom:0;font-size:10px;color:#818a9a}.dt-rail-separator{height:1px;width:25px;background:#343b49;margin:3px 0}.dt-rail-spacer{flex:1}
      .dt-flyout{position:absolute;left:60px;top:54px;width:264px;max-height:min(76vh,640px);overflow:auto;padding:10px;background:#1c212d;border:1px solid #394252;border-radius:8px;box-shadow:0 12px 36px #0009;display:none;pointer-events:auto;direction:rtl;backdrop-filter:blur(12px)}.dt-flyout.open{display:block}
      .dt-flyout-head{display:flex;justify-content:space-between;align-items:center;margin:0 0 8px;padding:0 2px 9px;border-bottom:1px solid #333b49;font-weight:700;color:#f0f3fa}.dt-flyout-sub{font-size:10px;color:#818b9b;font-weight:400}.dt-tool-list{display:grid;grid-template-columns:1fr 1fr;gap:4px}.dt-tool-row{display:flex;align-items:center;gap:3px;min-width:0}.dt-tool{flex:1;min-width:0;display:flex;align-items:center;gap:8px;min-height:38px;padding:6px 7px;border:1px solid transparent;border-radius:5px;background:transparent;color:#c2c8d2;text-align:right;cursor:pointer}.dt-tool:hover{background:#292f3b;border-color:#3d4656;color:#fff}.dt-tool.active{background:#20375b;border-color:#426da9;color:#f4f8ff}.dt-tool-icon{width:23px;height:23px;display:grid;place-items:center;border-radius:4px;background:#2b3341;color:#e0b84b;font-size:15px;flex-shrink:0}.dt-tool-label{flex:1;line-height:1.3}.dt-fav{width:22px;height:24px;border:0;background:transparent;color:#687386;cursor:pointer;font-size:14px;padding:0}.dt-fav.on{color:#f0c44b}.dt-empty{padding:16px 8px;color:#788395;text-align:center;line-height:1.8}
      .dt-flyout-footer{display:flex;gap:6px;margin-top:9px;padding-top:8px;border-top:1px solid #333b49}.dt-small-action{flex:1;padding:6px 7px;border:1px solid #3b4555;border-radius:5px;background:#262d3a;color:#cbd2de;cursor:pointer}.dt-small-action:hover{border-color:#6686b8}
      .dt-floating{position:absolute;display:none;align-items:center;gap:5px;padding:6px;background:#202633f5;border:1px solid #485366;border-radius:7px;box-shadow:0 6px 24px #0009;pointer-events:auto;direction:ltr;white-space:nowrap}.dt-floating.open{display:flex}.dt-float-sep{height:22px;width:1px;background:#465063;margin:0 2px}.dt-color{width:26px;height:26px;padding:1px;border:1px solid #4d586a;border-radius:4px;background:#222;cursor:pointer}.dt-select{height:27px;padding:0 6px;background:#2a3140;border:1px solid #465164;border-radius:4px;color:#e0e5ed;font-size:11px}.dt-float-button{height:27px;min-width:28px;padding:0 6px;border:1px solid transparent;border-radius:4px;background:transparent;color:#c5ccd8;cursor:pointer}.dt-float-button:hover{background:#353f50}.dt-float-button.danger:hover{color:#ff8888;background:#512d35}.dt-float-button.active{color:#8bb8ff;background:#273b5d}
      .dt-tree{position:absolute;right:10px;top:10px;bottom:10px;width:252px;max-height:calc(100% - 20px);display:none;flex-direction:column;background:#1c212df5;border:1px solid #394252;border-radius:8px;box-shadow:0 9px 30px #0008;pointer-events:auto;direction:rtl;overflow:hidden}.dt-tree.open{display:flex}.dt-tree-head{display:flex;align-items:center;justify-content:space-between;padding:10px;border-bottom:1px solid #343c4a;font-weight:700}.dt-tree-list{overflow:auto;flex:1;padding:6px}.dt-tree-row{display:flex;align-items:center;gap:4px;padding:5px;border-radius:5px;cursor:pointer;border:1px solid transparent}.dt-tree-row:hover{background:#2b3240}.dt-tree-row.selected{background:#22375a;border-color:#3a629b}.dt-tree-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#d7dce5;font-size:11px}.dt-tree-mini{width:25px;height:25px;border:0;border-radius:4px;background:transparent;color:#a6afbd;cursor:pointer}.dt-tree-mini:hover{background:#3a4353;color:white}.dt-tree-foot{padding:8px;border-top:1px solid #343c4a;color:#7f8a9a;font-size:10px}
      .dt-context-menu{position:absolute;z-index:50;display:none;min-width:155px;padding:5px;background:#202633;border:1px solid #485366;border-radius:6px;box-shadow:0 8px 24px #0009;pointer-events:auto;direction:rtl}.dt-context-menu.open{display:block}.dt-context-item{display:block;width:100%;padding:8px 10px;border:0;border-radius:4px;background:transparent;color:#d4dbe6;text-align:right;cursor:pointer}.dt-context-item:hover{background:#344155}.dt-context-item.danger{color:#ff9999}
      .dt-toast{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:none;padding:7px 12px;border:1px solid #465064;border-radius:6px;background:#1e2532f5;color:#dbe2ed;pointer-events:none;box-shadow:0 4px 20px #0008}.dt-toast.show{display:block}
      .dt-selection-handle{fill:#fff;stroke:#2962ff;stroke-width:1.5}.dt-crosshair-preview{stroke:#9aa6ba;stroke-dasharray:4 4}
      @media(max-width:720px){.dt-flyout{width:224px}.dt-tree{width:218px;right:6px}.dt-floating{max-width:calc(100% - 70px);flex-wrap:wrap}.dt-rail{left:5px}}
    `
    container.append(styleTag)

    const railButtons = new Map()
    const groupLabels = new Map()
    let toastTimer = 0

    function showToast(message) {
      toast.textContent = message
      toast.classList.add('show')
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => toast.classList.remove('show'), 2100)
    }
    function persistPreferences() {
      preferences.magnet = magnet
      preferences.keepDrawing = keepDrawing
      preferences.treeOpen = treeOpen
      savePreferences(preferences)
    }
    function addListener(target, type, handler, options) {
      target.addEventListener(type, handler, options)
      listeners.push(() => target.removeEventListener(type, handler, options))
    }
    function setStatus(message) { /* kept in title for accessibility */ ui.setAttribute('aria-label', message) }
    function scheduleRender() {
      if (rafId || destroyed) return
      rafId = requestAnimationFrame(() => { rafId = 0; render() })
    }

    // ----- Left drawing rail and category flyouts -----
    function buildRail() {
      for (const group of GROUPS) {
        const button = iconButton(group.label, group.icon, 'dt-rail-button has-flyout')
        button.addEventListener('click', () => {
          if (group.id === 'cursor') {
            activateCursor()
            closeFlyout()
            return
          }
          if (activeGroup === group.id && flyout.classList.contains('open')) closeFlyout()
          else openGroup(group.id)
        })
        rail.append(button)
        railButtons.set(group.id, button)
        groupLabels.set(group.id, group.label)
      }
      const sep = makeElement('div', 'dt-rail-separator')
      rail.append(sep)
      const keepButton = iconButton('ادامه رسم (Keep Drawing)', '♧', 'dt-rail-button')
      keepButton.addEventListener('click', () => {
        keepDrawing = !keepDrawing
        keepButton.classList.toggle('active', keepDrawing)
        persistPreferences()
        showToast(keepDrawing ? 'حالت ادامه رسم فعال شد' : 'حالت ادامه رسم غیرفعال شد')
      })
      keepButton.classList.toggle('active', keepDrawing)
      rail.append(keepButton)
      const magnetButton = iconButton('آهنربا: خاموش', '⌁', 'dt-rail-button')
      magnetButton.addEventListener('click', () => {
        magnet = magnet === 'off' ? 'weak' : magnet === 'weak' ? 'strong' : 'off'
        magnetButton.classList.toggle('active', magnet !== 'off')
        magnetButton.title = `آهنربا: ${magnet === 'off' ? 'خاموش' : magnet === 'weak' ? 'ضعیف' : 'قوی'}`
        persistPreferences()
        showToast(magnetButton.title)
      })
      magnetButton.classList.toggle('active', magnet !== 'off')
      rail.append(magnetButton)
      const treeButton = iconButton('مدیریت اشیاء', '☷', 'dt-rail-button')
      treeButton.classList.toggle('active', treeOpen)
      treeButton.addEventListener('click', () => {
        treeOpen = !treeOpen
        tree.classList.toggle('open', treeOpen)
        treeButton.classList.toggle('active', treeOpen)
        persistPreferences()
      })
      treeButton.classList.toggle('active', treeOpen)
      rail.append(treeButton)
      const undoButton = iconButton('بازگشت (Ctrl+Z)', '↶', 'dt-rail-button')
      undoButton.addEventListener('click', undo)
      rail.append(undoButton)
      const redoButton = iconButton('انجام مجدد (Ctrl+Y)', '↷', 'dt-rail-button')
      redoButton.addEventListener('click', redo)
      rail.append(redoButton)
      const spacer = makeElement('div', 'dt-rail-spacer')
      rail.append(spacer)
      const clearButton = iconButton('پاک کردن همه ترسیم‌ها', '⌫', 'dt-rail-button')
      clearButton.addEventListener('click', clearAll)
      rail.append(clearButton)
    }

    function closeFlyout() {
      flyout.classList.remove('open')
      activeGroup = null
      for (const [id, button] of railButtons) button.classList.toggle('active', id === 'cursor' && !activeTool)
    }

    function openGroup(groupId) {
      activeGroup = groupId
      flyout.replaceChildren()
      const group = GROUPS.find(item => item.id === groupId)
      if (!group) return
      const head = makeElement('div', 'dt-flyout-head')
      const title = makeElement('span', '', group.label)
      const hint = makeElement('span', 'dt-flyout-sub', groupId === 'favorites' ? 'ابزارهای منتخب' : 'ابزار رسم')
      head.append(title, hint)
      flyout.append(head)
      const list = makeElement('div', 'dt-tool-list')
      const items = groupId === 'favorites'
        ? TOOLS.filter(tool => preferences.favorites.includes(tool.id))
        : group.tools
      if (!items.length) {
        list.style.display = 'block'
        list.append(makeElement('div', 'dt-empty', 'هنوز ابزاری به علاقه‌مندی‌ها اضافه نشده است. از ستاره کنار هر ابزار استفاده کن.'))
      } else {
        for (const tool of items) list.append(buildToolButton(tool))
      }
      flyout.append(list)
      const foot = makeElement('div', 'dt-flyout-footer')
      const cancel = makeElement('button', 'dt-small-action', 'لغو رسم')
      cancel.type = 'button'
      cancel.addEventListener('click', () => { cancelDrawing(); closeFlyout() })
      const help = makeElement('button', 'dt-small-action', 'راهنما')
      help.type = 'button'
      help.addEventListener('click', () => showToast('ابزار را انتخاب کن؛ سپس نقاط را روی نمودار مشخص کن.'))
      foot.append(cancel, help)
      flyout.append(foot)
      flyout.classList.add('open')
      for (const [id, button] of railButtons) button.classList.toggle('active', id === groupId)
    }

    function buildToolButton(tool) {
      const row = makeElement('div', 'dt-tool-row')
      row.title = tool.hint
      const button = makeElement('button', 'dt-tool')
      button.type = 'button'
      const icon = makeElement('span', 'dt-tool-icon', tool.icon)
      const label = makeElement('span', 'dt-tool-label', tool.label)
      const star = makeElement('button', `dt-fav${preferences.favorites.includes(tool.id) ? ' on' : ''}`, '★')
      star.type = 'button'
      star.title = 'افزودن/حذف از علاقه‌مندی‌ها'
      star.addEventListener('click', event => {
        event.stopPropagation()
        const index = preferences.favorites.indexOf(tool.id)
        if (index >= 0) preferences.favorites.splice(index, 1)
        else preferences.favorites.push(tool.id)
        persistPreferences()
        openGroup(activeGroup)
      })
      button.append(icon, label)
      button.classList.toggle('active', activeTool === tool.id)
      button.addEventListener('click', () => {
        selectTool(tool.id)
        if (!keepDrawing) closeFlyout()
      })
      row.append(button, star)
      return row
    }

    function selectTool(toolId) {
      if (!toolById(toolId)) return
      activeTool = toolId
      pendingPoints = []
      previewPoint = null
      selectedId = null
      contextMenu.classList.remove('open')
      floating.classList.remove('open')
      canvas.style.pointerEvents = 'none'
      container.dataset.drawingMode = 'draw'
      showToast(`${toolById(toolId).label} · ${toolById(toolId).hint}`)
      if (activeGroup) openGroup(activeGroup)
      scheduleRender()
    }

    function activateCursor() {
      activeTool = null
      pendingPoints = []
      previewPoint = null
      container.dataset.drawingMode = 'cursor'
      selectedId = null
      canvas.style.pointerEvents = 'none'
      floating.classList.remove('open')
      closeContextMenu()
      scheduleRender()
    }

    function cancelDrawing() {
      activeTool = null
      pendingPoints = []
      previewPoint = null
      container.dataset.drawingMode = 'cursor'
      scheduleRender()
    }

    // ----- Coordinate conversion and snapping -----
    function normalizeTime(value) {
      if (typeof value === 'number') return value > 10_000_000_000 ? Math.floor(value / 1000) : Math.floor(value)
      if (value && typeof value === 'object' && 'year' in value) {
        return Math.floor(Date.UTC(value.year, value.month - 1, value.day) / 1000)
      }
      return null
    }

    function timeframeStepSeconds() {
      const tf = market.timeframe
      const fixed = { '1m':60,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400,'8h':28800,'12h':43200,'1d':86400,'1w':604800 }
      return fixed[tf] || 60
    }

    function timeAtCoordinate(x) {
      const direct = normalizeTime(chart.timeScale().coordinateToTime(x))
      if (finite(direct)) return direct
      // Allow anchors in the empty future area by extrapolating from the closest bar.
      const logical = chart.timeScale().coordinateToLogical(x)
      if (!finite(logical)) return null
      const base = series.dataByIndex(Math.round(logical), -1)
      if (!base || !base.time) return null
      const baseTime = normalizeTime(base.time)
      const baseX = chart.timeScale().timeToCoordinate(base.time)
      const baseLogical = baseX === null ? null : chart.timeScale().coordinateToLogical(baseX)
      if (!finite(baseTime) || !finite(baseLogical)) return null
      const steps = Math.round(logical - baseLogical)
      if (market.timeframe === '1M') {
        const date = new Date(baseTime * 1000)
        date.setUTCMonth(date.getUTCMonth() + steps)
        return Math.floor(date.getTime() / 1000)
      }
      return baseTime + steps * timeframeStepSeconds()
    }

    function pointFromEvent(event, applyMagnet = true) {
      const rect = container.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      const plotWidth = chart.timeScale().width()
      if (x < 0 || y < 0 || x > plotWidth || y > rect.height) return null
      let time = timeAtCoordinate(x)
      let price = series.coordinateToPrice(y)
      if (!finite(time) || !finite(price)) return null
      let point = { time, price }
      if (applyMagnet && magnet !== 'off') point = snapPoint(point, x, y)
      return point
    }

    function snapPoint(point, x, y) {
      try {
        const logical = chart.timeScale().coordinateToLogical(x)
        if (!finite(logical)) return point
        const bar = series.dataByIndex(Math.round(logical), -1)
        if (!bar || !('open' in bar)) return point
        const values = [bar.open, bar.high, bar.low, bar.close].filter(finite)
        let best = null, bestDistance = magnet === 'strong' ? 44 : 13
        for (const value of values) {
          const py = series.priceToCoordinate(value)
          if (py === null) continue
          const distance = Math.abs(py - y)
          if (distance < bestDistance) { bestDistance = distance; best = value }
        }
        const normalized = normalizeTime(bar.time)
        return { time: normalized ?? point.time, price: best ?? point.price }
      } catch {
        return point
      }
    }

    function toPixel(point) {
      if (!point) return null
      const x = chart.timeScale().timeToCoordinate(point.time)
      const y = series.priceToCoordinate(point.price)
      return x === null || y === null || !finite(x) || !finite(y) ? null : { x, y }
    }

    // ----- Canvas rendering -----
    function drawLine(a, b, style, extend = 'none') {
      if (!a || !b) return
      let x1 = a.x, y1 = a.y, x2 = b.x, y2 = b.y
      const width = chart.timeScale().width()
      if (extend === 'right') {
        if (Math.abs(x2 - x1) > 0.001) {
          const slope = (y2 - y1) / (x2 - x1)
          y2 = y1 + slope * (width - x1); x2 = width
        } else {
          y2 = b.y >= a.y ? container.clientHeight : 0
        }
      } else if (extend === 'both') {
        if (Math.abs(x2 - x1) > 0.001) {
          const slope = (y2 - y1) / (x2 - x1)
          const yAtZero = y1 - slope * x1
          x1 = 0; y1 = yAtZero; x2 = width; y2 = yAtZero + slope * width
        } else {
          x1 = x2; y1 = 0; y2 = container.clientHeight
        }
      }
      ctx.save()
      ctx.globalAlpha = style.opacity ?? 1
      ctx.strokeStyle = style.color || DEFAULT_STYLE.color
      ctx.lineWidth = style.width || 2
      ctx.setLineDash(style.lineStyle === 'dashed' ? [7, 5] : style.lineStyle === 'dotted' ? [2, 4] : [])
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore()
    }

    function drawRect(a, b, style, fill = true) {
      if (!a || !b) return
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
      const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
      ctx.save(); ctx.globalAlpha = style.opacity ?? 1; ctx.strokeStyle = style.color || DEFAULT_STYLE.color; ctx.lineWidth = style.width || 2
      if (fill) { ctx.fillStyle = style.fill || DEFAULT_STYLE.fill; ctx.fillRect(x, y, w, h) }
      ctx.strokeRect(x, y, w, h); ctx.restore()
    }

    function label(text, x, y, color = '#e0e5ed') {
      ctx.save(); ctx.font = '11px Arial'; const width = ctx.measureText(text).width
      ctx.fillStyle = '#1b202b'; ctx.fillRect(x + 7, y - 19, width + 10, 17)
      ctx.fillStyle = color; ctx.fillText(text, x + 12, y - 7); ctx.restore()
    }

    function drawObject(item, preview = false) {
      if (!item.is_visible) return
      const points = item.geometry.points || []
      const visiblePoints = preview && previewPoint ? [...points, previewPoint] : points
      const pixels = visiblePoints.map(toPixel)
      const style = { ...DEFAULT_STYLE, ...(item.style || {}) }
      const selected = item.localId === selectedId
      const a = pixels[0], b = pixels[1], c = pixels[2]
      switch (item.tool_id) {
        case 'horizontal_line': if (a) drawLine({x:0,y:a.y},{x:chart.timeScale().width(),y:a.y},style); break
        case 'vertical_line': if (a) drawLine({x:a.x,y:0},{x:a.x,y:container.clientHeight},style); break
        case 'cross_line': if (a) { drawLine({x:0,y:a.y},{x:chart.timeScale().width(),y:a.y},style); drawLine({x:a.x,y:0},{x:a.x,y:container.clientHeight},style) } break
        case 'horizontal_ray': if (a) drawLine(a,{x:chart.timeScale().width(),y:a.y},style); break
        case 'line': if (a && b) drawLine(a,b,style,'both'); break
        case 'ray': if (a && b) drawLine(a,b,style,'right'); break
        case 'segment': case 'trend_line': if (a && b) drawLine(a,b,style); break
        case 'measure':
          if (a && b) {
            drawLine(a,b,style)
            const delta = points[1].price - points[0].price
            const percent = points[0].price ? delta / points[0].price * 100 : 0
            const bars = Math.abs(points[1].time - points[0].time)
            label(`${delta >= 0 ? '+' : ''}${formatPrice(delta)} · ${percent.toFixed(2)}% · ${bars}s`,b.x,b.y,style.color)
          }
          break
        case 'price_range':
          if (a && b) { drawRect({x:a.x,y:b.y},{x:b.x,y:a.y},style); label(`${formatPrice(Math.abs(points[1].price-points[0].price))}`,b.x,b.y,style.color) }
          break
        case 'date_range':
          if (a && b) { const x=Math.min(a.x,b.x),w=Math.abs(b.x-a.x); ctx.save();ctx.fillStyle=style.fill;ctx.globalAlpha=style.opacity??1;ctx.fillRect(x,0,w,container.clientHeight);ctx.strokeStyle=style.color;ctx.strokeRect(x,0,w,container.clientHeight);ctx.restore() }
          break
        case 'date_price_range': if (a && b) drawRect(a,b,style); break
        case 'long_position': case 'short_position':
          if (a && b && c) {
            const left=Math.min(a.x,b.x,c.x), right=Math.max(a.x,b.x,c.x), width=Math.max(14,right-left)
            const entry=a.y, stop=b.y, target=c.y
            const profitTop=Math.min(entry,target), profitHeight=Math.abs(target-entry)
            const riskTop=Math.min(entry,stop), riskHeight=Math.abs(stop-entry)
            ctx.save();ctx.fillStyle=item.tool_id==='long_position'?'rgba(38,166,154,.22)':'rgba(239,83,80,.22)';ctx.fillRect(left,profitTop,width,profitHeight)
            ctx.fillStyle='rgba(239,83,80,.17)';ctx.fillRect(left,riskTop,width,riskHeight)
            ctx.strokeStyle=style.color;ctx.lineWidth=style.width;ctx.strokeRect(left,Math.min(profitTop,riskTop),width,Math.max(profitTop+profitHeight,riskTop+riskHeight)-Math.min(profitTop,riskTop));ctx.restore()
            const entryPrice=points[0].price, stopPrice=points[1].price, targetPrice=points[2].price
            const risk=Math.abs(entryPrice-stopPrice), reward=Math.abs(targetPrice-entryPrice), rr=risk ? reward/risk : 0
            label(`${item.tool_id==='long_position'?'LONG':'SHORT'} · R/R ${rr.toFixed(2)}`,left,Math.min(profitTop,riskTop),style.color)
          }
          break
        case 'text': if (a) { ctx.save();ctx.globalAlpha=style.opacity??1;ctx.font=`${style.fontSize||14}px Arial`;ctx.fillStyle=style.color;ctx.fillText(item.geometry.text||'متن',a.x,a.y);ctx.restore() } break
      }
      if (selected) {
        for (const pixel of pixels) if (pixel) {
          ctx.save();ctx.fillStyle='#f8fafc';ctx.strokeStyle='#2962ff';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(pixel.x,pixel.y,5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore()
        }
      }
    }

    function render() {
      if (!ctx || destroyed) return
      const ratio = Math.max(1, window.devicePixelRatio || 1)
      const rect = container.getBoundingClientRect()
      ctx.setTransform(ratio,0,0,ratio,0,0)
      ctx.clearRect(0,0,rect.width,rect.height)
      ctx.save();ctx.beginPath();ctx.rect(0,0,chart.timeScale().width(),rect.height);ctx.clip()
      for (const item of drawings) drawObject(item)
      if (activeTool && pendingPoints.length) {
        const preview = { localId:'__preview__',tool_id:activeTool,geometry:{points:[...pendingPoints]},style:DEFAULT_STYLE,is_visible:true }
        drawObject(preview,true)
        if (previewPoint) {
          const pixel=toPixel(previewPoint)
          if (pixel) { ctx.save();ctx.strokeStyle='#92a7c8';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(pixel.x,0);ctx.lineTo(pixel.x,rect.height);ctx.moveTo(0,pixel.y);ctx.lineTo(chart.timeScale().width(),pixel.y);ctx.stroke();ctx.restore() }
        }
      }
      ctx.restore()
      positionFloatingToolbar()
    }

    function resizeCanvas() {
      const rect = container.getBoundingClientRect(), ratio = Math.max(1,window.devicePixelRatio||1)
      canvas.width=Math.max(1,Math.round(rect.width*ratio));canvas.height=Math.max(1,Math.round(rect.height*ratio))
      canvas.style.width=`${rect.width}px`;canvas.style.height=`${rect.height}px`
      ctx.setTransform(ratio,0,0,ratio,0,0)
      scheduleRender()
    }

    // ----- Persistence, debounced per object and serialized per object -----
    function apiPayload(item) {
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

    async function writeDrawing(item) {
      if (destroyed) return
      const key = item.localId
      if (saving.has(key)) { queuedSnapshots.set(key, clone(item)); return saving.get(key) }
      const promise = (async () => {
        const snapshot = clone(item)
        try {
          const isNew = !snapshot.id
          let response = await fetch(isNew ? '/api/drawings' : `/api/drawings/${snapshot.id}`, {
            method: isNew ? 'POST' : 'PATCH',
            headers: { 'Content-Type':'application/json' },
            body: JSON.stringify(isNew ? apiPayload(snapshot) : {
              geometry:snapshot.geometry,style:snapshot.style,is_visible:snapshot.is_visible,
              is_locked:snapshot.is_locked,z_index:snapshot.z_index,
            }),
          })
          // Undoing a deletion restores the same local object; recreate it if its old id is gone.
          if (!isNew && response.status === 404) {
            const payload = apiPayload(snapshot)
            response = await fetch('/api/drawings', {
              method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify(payload),
            })
          }
          if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
          if (isNew || response.status === 201) {
            const saved=await response.json()
            const current=drawings.find(entry=>entry.localId===key)
            if (current) { current.id=saved.id;current.created_at=saved.created_at;current.updated_at=saved.updated_at }
            // If the user undid a pending create before the POST completed, remove the orphan.
            if (!current && !drawings.some(entry => entry.localId === key)) {
              try { await fetch(`/api/drawings/${saved.id}`, { method: 'DELETE' }) } catch (cleanupError) { logger.error('orphan drawing cleanup failed', cleanupError) }
            }
            // Keep the server id in history snapshots so Undo can delete a just-created drawing.
            for (const state of history) {
              const historic = state.find(entry => entry.localId === key)
              if (historic && !historic.id) historic.id = saved.id
            }
          }
          return true
        } catch (error) {
          logger.error('[drawing-tools] persist failed',error)
          showToast('ذخیره انجام نشد؛ سرور و جدول drawings را بررسی کن')
          notify('ابزارهای رسم','ذخیره ترسیم ناموفق بود.','error')
          return false
        }
      })()
      saving.set(key,promise)
      await promise
      saving.delete(key)
      const queued=queuedSnapshots.get(key)
      queuedSnapshots.delete(key)
      const current=drawings.find(entry=>entry.localId===key)
      if (queued && current && !destroyed) await writeDrawing(current)
    }

    function scheduleSave(item, immediate = false) {
      if (!item) return
      if (saveTimers.has(item.localId)) clearTimeout(saveTimers.get(item.localId))
      const run=()=>{saveTimers.delete(item.localId);void writeDrawing(item)}
      if (immediate) run()
      else saveTimers.set(item.localId,setTimeout(run,550))
      setStatus('تغییرات در صف ذخیره خودکار است')
    }

    async function loadDrawings() {
      const sequence=++loadSequence
      try {
        const query=new URLSearchParams({exchange:market.exchange,symbol:market.symbol,timeframe:market.timeframe})
        const response=await fetch(`/api/drawings?${query}`)
        if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
        const payload=await response.json()
        if (destroyed || sequence!==loadSequence) return
        drawings=(payload.drawings||[]).map(item=>({...item,localId:item.id,geometry:normalizeGeometry(item.geometry)}))
        history=[clone(drawings)];historyIndex=0
        renderTree();scheduleRender()
        setStatus(`${drawings.length} ترسیم بارگذاری شد`)
      } catch(error) {
        logger.error('[drawing-tools] loading failed',error)
        showToast('بارگذاری ترسیم‌ها ناموفق بود؛ جدول drawings و API را بررسی کن')
      }
    }

    function normalizeGeometry(geometry) {
      const safe=geometry && typeof geometry==='object' ? geometry : {}
      return { ...safe, points:Array.isArray(safe.points)?safe.points.filter(p=>finite(p.time)&&finite(p.price)):[] }
    }

    function pushHistory() {
      if (suppressHistory) return
      history=history.slice(0,historyIndex+1)
      history.push(clone(drawings))
      if (history.length>100) history.shift()
      historyIndex=history.length-1
    }

    async function syncSnapshot(previous, next) {
      const before=new Map(previous.map(item=>[item.localId,item]))
      const after=new Map(next.map(item=>[item.localId,item]))
      for (const [key,item] of before) if (!after.has(key) && item.id) {
        try { await fetch(`/api/drawings/${item.id}`,{method:'DELETE'}) } catch(error){logger.error('undo delete failed',error)}
      }
      for (const item of next) {
        const old=before.get(item.localId)
        if (!old || JSON.stringify(old.geometry)!==JSON.stringify(item.geometry) || JSON.stringify(old.style)!==JSON.stringify(item.style) || old.is_visible!==item.is_visible || old.is_locked!==item.is_locked) {
          const current=drawings.find(d=>d.localId===item.localId)
          if (current) await writeDrawing(current)
        }
      }
    }

    function restoreHistory(index) {
      if (index<0 || index>=history.length || index===historyIndex) return
      const previous=clone(drawings), next=clone(history[index])
      suppressHistory=true;drawings=next;historyIndex=index;suppressHistory=false
      selectedId=null;floating.classList.remove('open');renderTree();scheduleRender();void syncSnapshot(previous,next)
    }
    function undo(){restoreHistory(historyIndex-1)}
    function redo(){restoreHistory(historyIndex+1)}

    // ----- Object selection, hit testing and pointer handling -----
    function objectSegments(item, p) {
      const a=p[0],b=p[1],c=p[2]
      if (!a) return []
      switch(item.tool_id){
        case 'horizontal_line':return [[{x:0,y:a.y},{x:chart.timeScale().width(),y:a.y}]]
        case 'vertical_line':return [[{x:a.x,y:0},{x:a.x,y:container.clientHeight}]]
        case 'cross_line':return [[{x:0,y:a.y},{x:chart.timeScale().width(),y:a.y}],[{x:a.x,y:0},{x:a.x,y:container.clientHeight}]]
        case 'horizontal_ray':return [[a,{x:chart.timeScale().width(),y:a.y}]]
        case 'line':return b?(Math.abs(b.x-a.x)<0.001?[[{x:a.x,y:0},{x:a.x,y:container.clientHeight}]]:[[ {x:0,y:a.y-(b.y-a.y)*a.x/(b.x-a.x)},{x:chart.timeScale().width(),y:a.y+(b.y-a.y)*(chart.timeScale().width()-a.x)/(b.x-a.x)} ]]):[]
        case 'ray':case 'segment':case 'trend_line':case 'measure':return b?[[a,b]]:[]
        case 'price_range':case 'date_price_range':return b?[[{x:a.x,y:b.y},{x:b.x,y:b.y}],[{x:b.x,y:b.y},{x:b.x,y:a.y}],[{x:b.x,y:a.y},{x:a.x,y:a.y}],[{x:a.x,y:a.y},{x:a.x,y:b.y}]]:[]
        case 'date_range':return b?[[{x:a.x,y:0},{x:a.x,y:container.clientHeight}],[{x:b.x,y:0},{x:b.x,y:container.clientHeight}]]:[]
        case 'long_position':case 'short_position':return b&&c?[[a,b],[a,c],[b,c]]:[]
        default:return []
      }
    }

    function hitTest(point) {
      let best=null,bestDistance=10
      for(const item of [...drawings].reverse()){
        if(!item.is_visible)continue
        const pixels=(item.geometry.points||[]).map(toPixel)
        for(let index=0;index<pixels.length;index++){
          const pixel=pixels[index];if(!pixel)continue
          const distance=Math.hypot(point.x-pixel.x,point.y-pixel.y)
          if(distance<bestDistance){bestDistance=distance;best={item,anchorIndex:index,body:false}}
        }
        if(best?.item===item)continue
        for(const [a,b] of objectSegments(item,pixels)){
          const distance=distanceToSegment(point,a,b)
          if(distance<bestDistance){bestDistance=distance;best={item,anchorIndex:null,body:true}}
        }
        if(item.tool_id==='text'&&pixels[0]){
          const width=Math.max(20,ctx.measureText(item.geometry.text||'متن').width+8)
          if(point.x>=pixels[0].x-3&&point.x<=pixels[0].x+width&&point.y>=pixels[0].y-20&&point.y<=pixels[0].y+6){best={item,anchorIndex:null,body:true};bestDistance=0}
        }
      }
      return best
    }

    function getPointerPoint(event) {
      const rect=container.getBoundingClientRect()
      return {x:event.clientX-rect.left,y:event.clientY-rect.top}
    }

    function handlePointerDown(event) {
      if (event.target.closest('.dt-ui')) return
      const pixel=getPointerPoint(event)
      if (activeTool) {
        const point=pointFromEvent(event)
        if(!point)return
        event.preventDefault();event.stopPropagation()
        pointerState={kind:'draw',start:point,pointerId:event.pointerId}
        container.setPointerCapture?.(event.pointerId)
        previewPoint=point;scheduleRender()
        return
      }
      const hit=hitTest(pixel)
      if(hit){
        event.preventDefault();event.stopPropagation()
        selectedId=hit.item.localId
        if(!hit.item.is_locked){
          pointerState={kind:'move',item:hit.item,start:pointFromEvent(event,false),original:clone(hit.item.geometry),anchorIndex:hit.anchorIndex}
          container.setPointerCapture?.(event.pointerId)
        }
        renderFloatingToolbar();renderTree();scheduleRender()
      }else{
        selectedId=null;floating.classList.remove('open');renderTree();scheduleRender()
      }
    }

    function handlePointerMove(event) {
      if(!pointerState){
        if(activeTool&&pendingPoints.length){previewPoint=pointFromEvent(event);scheduleRender()}
        return
      }
      const point=pointFromEvent(event)
      if(!point)return
      if(pointerState.kind==='draw'){
        previewPoint=point;scheduleRender();return
      }
      if(pointerState.kind==='move'){
        event.preventDefault();event.stopPropagation()
        const state=pointerState,deltaTime=point.time-state.start.time,deltaPrice=point.price-state.start.price
        const original=state.original.points
        const next=original.map((anchor,index)=>{
          if(state.anchorIndex!==null&&state.anchorIndex!==undefined)return index===state.anchorIndex?{time:point.time,price:point.price}:anchor
          return {time:anchor.time+deltaTime,price:anchor.price+deltaPrice}
        })
        state.item.geometry={...state.original,points:next}
        scheduleRender();renderFloatingToolbar()
      }
    }

    function createDrawing(points) {
      const tool=toolById(activeTool);if(!tool)return
      let textValue
      if(tool.id==='text'){
        textValue=window.prompt('متن روی نمودار:','یادداشت')
        if(!textValue){pendingPoints=[];previewPoint=null;scheduleRender();return}
      }
      const item={localId:`local-${crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`}`,tool_id:tool.id,geometry:{version:1,points:clone(points),...(textValue?{text:textValue}:{})},style:{...DEFAULT_STYLE},is_visible:true,is_locked:false,z_index:drawings.length}
      drawings.push(item);selectedId=item.localId;pushHistory();scheduleSave(item,true);renderTree();renderFloatingToolbar()
      pendingPoints=[];previewPoint=null
      if(!keepDrawing){activeTool=null;closeFlyout();container.dataset.drawingMode='cursor'}
      scheduleRender()
      showToast(`${tool.label} ایجاد شد`)
    }

    function handlePointerUp(event) {
      if(!pointerState)return
      const state=pointerState;pointerState=null
      if(state.kind==='move'){
        scheduleSave(state.item);pushHistory();scheduleRender();return
      }
      if(state.kind==='draw'){
        const point=pointFromEvent(event)||state.start
        const tool=toolById(activeTool);if(!tool)return
        pendingPoints=[...pendingPoints,point]
        previewPoint=null
        if(pendingPoints.length>=tool.points)createDrawing(pendingPoints)
        else {showToast(`نقطه ${pendingPoints.length+1} از ${tool.points} را انتخاب کن`);scheduleRender()}
      }
    }

    function handleContextMenu(event) {
      if(event.target.closest('.dt-ui'))return
      const hit=hitTest(getPointerPoint(event));if(!hit)return
      event.preventDefault();selectedId=hit.item.localId;renderTree();renderFloatingToolbar()
      contextMenu.replaceChildren()
      const actions=[
        ['کپی ترسیم',()=>duplicateSelected()],
        [hit.item.is_locked?'بازکردن قفل':'قفل کردن',()=>toggleLock(hit.item)],
        [hit.item.is_visible?'مخفی کردن':'نمایش دادن',()=>toggleVisibility(hit.item)],
        ['حذف',()=>deleteSelected(),true],
      ]
      for(const [title,action,danger] of actions){const button=makeElement('button',`dt-context-item${danger?' danger':''}`,title);button.addEventListener('click',()=>{action();closeContextMenu()});contextMenu.append(button)}
      const rect=container.getBoundingClientRect();contextMenu.style.left=`${Math.min(event.clientX-rect.left,rect.width-170)}px`;contextMenu.style.top=`${Math.min(event.clientY-rect.top,rect.height-150)}px`;contextMenu.classList.add('open')
    }

    function closeContextMenu(){contextMenu.classList.remove('open')}

    function selectedItem(){return drawings.find(item=>item.localId===selectedId)||null}

    // ----- Floating properties toolbar -----
    function positionFloatingToolbar(){
      if(!floating.classList.contains('open'))return
      const item=selectedItem();if(!item){floating.classList.remove('open');return}
      const point=(item.geometry.points||[])[0],pixel=toPixel(point)
      if(!pixel)return
      const left=Math.max(62,Math.min(container.clientWidth-300,pixel.x-35))
      const top=Math.max(8,Math.min(container.clientHeight-45,pixel.y-52))
      floating.style.left=`${left}px`;floating.style.top=`${top}px`
    }

    function renderFloatingToolbar(){
      const item=selectedItem();floating.replaceChildren()
      if(!item){floating.classList.remove('open');return}
      const style={...DEFAULT_STYLE,...item.style}
      const color=document.createElement('input');color.type='color';color.className='dt-color';color.value=style.color
      color.title='رنگ ترسیم';color.addEventListener('input',()=>updateSelectedStyle({color:color.value}));floating.append(color)
      const width=document.createElement('select');width.className='dt-select';width.title='ضخامت خط'
      for(const value of [1,2,3,4,5]){const option=document.createElement('option');option.value=String(value);option.textContent=`${value}px`;width.append(option)}
      width.value=String(style.width);width.addEventListener('change',()=>updateSelectedStyle({width:Number(width.value)}));floating.append(width)
      const lineStyle=document.createElement('select');lineStyle.className='dt-select';lineStyle.title='نوع خط'
      for(const [value,title] of [['solid','پیوسته'],['dashed','خط‌چین'],['dotted','نقطه‌چین']]){const option=document.createElement('option');option.value=value;option.textContent=title;lineStyle.append(option)}
      lineStyle.value=style.lineStyle;lineStyle.addEventListener('change',()=>updateSelectedStyle({lineStyle:lineStyle.value}));floating.append(lineStyle)
      if(['price_range','date_range','date_price_range','long_position','short_position'].includes(item.tool_id)){
        const fill=document.createElement('input');fill.type='color';fill.className='dt-color';fill.title='رنگ پس‌زمینه';fill.value=toHex(style.color)
        fill.addEventListener('input',()=>updateSelectedStyle({fill:hexToRgba(fill.value,.15)}));floating.append(fill)
      }
      const sep=makeElement('span','dt-float-sep');floating.append(sep)
      const lock=iconButton(item.is_locked?'بازکردن قفل':'قفل','🔒','dt-float-button');lock.classList.toggle('active',item.is_locked);lock.addEventListener('click',()=>toggleLock(item));floating.append(lock)
      const eye=iconButton(item.is_visible?'مخفی کردن':'نمایش دادن',item.is_visible?'◉':'◎','dt-float-button');eye.addEventListener('click',()=>toggleVisibility(item));floating.append(eye)
      const duplicate=iconButton('کپی','▢','dt-float-button');duplicate.addEventListener('click',duplicateSelected);floating.append(duplicate)
      const remove=iconButton('حذف','⌫','dt-float-button danger');remove.addEventListener('click',deleteSelected);floating.append(remove)
      floating.classList.add('open');positionFloatingToolbar()
    }

    function toHex(value){
      if(/^#[0-9a-f]{6}$/i.test(value||''))return value
      return '#f0b90b'
    }
    function hexToRgba(hex,alpha){const value=parseInt(hex.slice(1),16);return `rgba(${(value>>16)&255},${(value>>8)&255},${value&255},${alpha})`}

    function updateSelectedStyle(changes){
      const item=selectedItem();if(!item||item.is_locked)return
      item.style={...item.style,...changes};scheduleSave(item);pushHistory();scheduleRender()
    }

    function toggleLock(item){item.is_locked=!item.is_locked;scheduleSave(item);pushHistory();renderTree();renderFloatingToolbar();scheduleRender()}
    function toggleVisibility(item){item.is_visible=!item.is_visible;scheduleSave(item);pushHistory();renderTree();scheduleRender()}

    function renderTree(){
      tree.replaceChildren()
      const head=makeElement('div','dt-tree-head')
      head.append(makeElement('span','','مدیریت اشیاء'),iconButton('بستن','×','dt-tree-mini'))
      head.lastChild.addEventListener('click',()=>{treeOpen=false;tree.classList.remove('open');persistPreferences()})
      tree.append(head)
      const list=makeElement('div','dt-tree-list')
      if(!drawings.length)list.append(makeElement('div','dt-empty','هنوز ترسیمی وجود ندارد. از نوار ابزار سمت چپ یک ابزار انتخاب کن.'))
      for(const item of [...drawings].sort((a,b)=>(b.z_index||0)-(a.z_index||0))){
        const row=makeElement('div',`dt-tree-row${item.localId===selectedId?' selected':''}`)
        const visibility=iconButton(item.is_visible?'مخفی':'نمایش',item.is_visible?'◉':'◎','dt-tree-mini')
        visibility.addEventListener('click',event=>{event.stopPropagation();toggleVisibility(item)})
        const name=makeElement('span','dt-tree-name',`${toolById(item.tool_id)?.label||item.tool_id}${item.geometry.text?` · ${item.geometry.text}`:''}`)
        const lock=iconButton(item.is_locked?'قفل است':'قفل نیست',item.is_locked?'🔒':'⌑','dt-tree-mini')
        lock.addEventListener('click',event=>{event.stopPropagation();toggleLock(item)})
        row.append(visibility,name,lock);row.addEventListener('click',()=>{selectedId=item.localId;renderTree();renderFloatingToolbar();scheduleRender()})
        list.append(row)
      }
      tree.append(list)
      tree.append(makeElement('div','dt-tree-foot',`${drawings.length} شیء · مرتب‌شده بر اساس لایه`))
      tree.classList.toggle('open',treeOpen)
    }

    function duplicateSelected(){
      const item=selectedItem();if(!item)return
      const copy={...clone(item),id:undefined,localId:`local-${crypto.randomUUID?.()||Date.now()}`,geometry:{...clone(item.geometry),points:(item.geometry.points||[]).map(p=>({...p,time:p.time+60,price:p.price}))},is_locked:false,z_index:drawings.length}
      drawings.push(copy);selectedId=copy.localId;pushHistory();scheduleSave(copy,true);renderTree();renderFloatingToolbar();scheduleRender()
    }

    async function deleteSelected(){
      const item=selectedItem();if(!item)return
      if(item.is_locked){showToast('این ترسیم قفل است');return}
      if(saveTimers.has(item.localId)){clearTimeout(saveTimers.get(item.localId));saveTimers.delete(item.localId)}
      if(item.id){
        try{const response=await fetch(`/api/drawings/${item.id}`,{method:'DELETE'});if(!response.ok&&response.status!==404)throw new Error(await response.text())}
        catch(error){logger.error('drawing delete failed',error);notify('ابزارهای رسم','حذف ترسیم ناموفق بود.','error');return}
      }
      drawings=drawings.filter(entry=>entry.localId!==selectedId);selectedId=null;pushHistory();renderTree();renderFloatingToolbar();scheduleRender()
    }

    async function clearAll(){
      if(!drawings.length)return
      if(!window.confirm(`تمام ${drawings.length} ترسیم این نماد حذف شود؟`))return
      const previous=clone(drawings)
      for(const timer of saveTimers.values())clearTimeout(timer)
      saveTimers.clear()
      drawings=[];selectedId=null;pushHistory();renderTree();renderFloatingToolbar();scheduleRender()
      for(const item of previous){
        if(item.id){
          try{const response=await fetch(`/api/drawings/${item.id}`,{method:'DELETE'});if(!response.ok&&response.status!==404)throw new Error(await response.text())}
          catch(error){logger.error('bulk delete failed',error);showToast('حذف همه ترسیم‌ها کامل نشد؛ اتصال سرور را بررسی کن')}
        }
      }
    }

    // ----- Keyboard and UI event wiring -----
    function onKeyDown(event){
      const tag=document.activeElement?.tagName
      const typing=['INPUT','SELECT','TEXTAREA'].includes(tag)
      if(event.key==='Escape'){cancelDrawing();closeFlyout();closeContextMenu();return}
      if(typing)return
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();event.shiftKey?redo():undo();return}
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='y'){event.preventDefault();redo();return}
      if((event.key==='Delete'||event.key==='Backspace')&&selectedId){event.preventDefault();void deleteSelected()}
      if(event.key==='Enter'&&activeTool&&pendingPoints.length){const tool=toolById(activeTool);if(tool&&pendingPoints.length>=tool.points)createDrawing(pendingPoints)}
    }
    function onOutsideClick(event){
      if(!event.target.closest('.dt-flyout')&&!event.target.closest('.dt-rail-button'))closeFlyout()
      if(!event.target.closest('.dt-context-menu'))closeContextMenu()
    }
    function onRangeChanged(){scheduleRender()}
    function onCrosshairMove(){if(activeTool&&pendingPoints.length)scheduleRender()}

    buildRail()
    setStatus('ابزارهای رسم آماده هستند')
    renderTree()
    addListener(container,'pointerdown',handlePointerDown,true)
    addListener(container,'pointermove',handlePointerMove,true)
    addListener(container,'pointerup',handlePointerUp,true)
    addListener(container,'pointercancel',handlePointerUp,true)
    addListener(container,'contextmenu',handleContextMenu,true)
    addListener(document,'pointerdown',onOutsideClick,true)
    addListener(window,'keydown',onKeyDown)
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChanged)
    chart.subscribeCrosshairMove(onCrosshairMove)
    const resizeObserver=new ResizeObserver(resizeCanvas)
    resizeObserver.observe(container)
    cleanupCallbacks.push(()=>resizeObserver.disconnect())
    resizeCanvas()
    if(treeOpen)tree.classList.add('open')
    if(preferences.favorites.length) railButtons.get('favorites')?.classList.add('has-flyout')
    void loadDrawings()

    let cleanupPromise=null
    const cleanup=async()=>{
      if(cleanupPromise)return cleanupPromise
      cleanupPromise=(async()=>{
        const pendingKeys = new Set([...saveTimers.keys(), ...queuedSnapshots.keys()])
        for(const timer of saveTimers.values())clearTimeout(timer)
        saveTimers.clear()
        const pending=drawings.filter(item=>pendingKeys.has(item.localId))
        await Promise.all([...saving.values()])
        await Promise.all(pending.map(item=>writeDrawing(item)))
        await Promise.all([...saving.values()])
        for (const key of queuedSnapshots.keys()) {
          const current = drawings.find(item => item.localId === key)
          if (current) await writeDrawing(current)
        }
        destroyed=true
        for(const remove of listeners.splice(0))remove()
        for(const callback of cleanupCallbacks.splice(0))callback()
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChanged)
        chart.unsubscribeCrosshairMove(onCrosshairMove)
        if(rafId)cancelAnimationFrame(rafId)
        clearTimeout(toastTimer)
        ui.remove();styleTag.remove()
        delete container.dataset.drawingMode
      })()
      return cleanupPromise
    }
    context.onDispose(()=>{void cleanup()})
    return cleanup
  },

  deactivate() {},
}
