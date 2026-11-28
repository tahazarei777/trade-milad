const DEFAULT_STYLE = {
    color: '#f0b90b',
    width: 2,
    lineStyle: 'solid',
    fill: 'rgba(240, 185, 11, 0.14)',
    fontSize: 14,
    opacity: 1,
}

const TOOLS = [
    {id: 'line', label: 'خط', icon: '／', group: 'lines', points: 2},
    {id: 'segment', label: 'پاره‌خط', icon: '╱', group: 'lines', points: 2},
    {id: 'trend_line', label: 'خط روند', icon: '⌁', group: 'lines', points: 2},
    {id: 'ray', label: 'نیم‌خط', icon: '↗', group: 'lines', points: 2},
    {id: 'horizontal_ray', label: 'نیم‌خط افقی', icon: '⟶', group: 'lines', points: 1},
    {id: 'horizontal_line', label: 'خط افقی', icon: '―', group: 'lines', points: 1},
    {id: 'vertical_line', label: 'خط عمودی', icon: '│', group: 'lines', points: 1},
    {id: 'cross_line', label: 'خط متقاطع', icon: '＋', group: 'lines', points: 1},
    {id: 'measure', label: 'اندازه‌گیری', icon: '↔', group: 'measure', points: 2},
    {id: 'price_range', label: 'محدوده قیمت', icon: '↕', group: 'measure', points: 2},
    {id: 'date_range', label: 'محدوده زمانی', icon: '▥', group: 'measure', points: 2},
    {id: 'date_price_range', label: 'محدوده زمان و قیمت', icon: '▧', group: 'measure', points: 2},
    {id: 'long_position', label: 'موقعیت خرید (Long)', icon: '↗', group: 'positions', points: 3},
    {id: 'short_position', label: 'موقعیت فروش (Short)', icon: '↘', group: 'positions', points: 3},
    {id: 'text', label: 'متن', icon: 'T', group: 'annotation', points: 1},
]

const GROUPS = [
    {id: 'favorites', label: 'علاقه‌مندی‌ها', icon: '★'},
    {id: 'lines', label: 'خطوط و روندها', icon: '／'},
    {id: 'measure', label: 'اندازه‌گیری', icon: '↔'},
    {id: 'positions', label: 'موقعیت‌های معاملاتی', icon: '▤'},
    {id: 'annotation', label: 'یادداشت‌گذاری', icon: 'T'},
]

const PREFS_KEY = 'trade-milad:drawing-tools:preferences:v3'
const clone = value => JSON.parse(JSON.stringify(value))
const finite = value => typeof value === 'number' && Number.isFinite(value)
const toolById = id => TOOLS.find(tool => tool.id === id)
const formatPrice = value => Number(value).toLocaleString('en-US', {maximumFractionDigits: 8})
const activeSessions = new WeakMap()

function element(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
}

function actionButton(title, text, className = 'td-action') {
    const button = element('button', className, text)
    button.type = 'button'
    button.title = title
    button.setAttribute('aria-label', title)
    return button
}

function normalizeTime(value) {
    if (typeof value === 'number') return value > 10_000_000_000 ? Math.floor(value / 1000) : Math.floor(value)
    if (value && typeof value === 'object' && 'year' in value) {
        return Math.floor(Date.UTC(value.year, value.month - 1, value.day) / 1000)
    }
    return null
}

function readPreferences() {
    try {
        const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')
        return {
            favorites: Array.isArray(saved.favorites)
                ? saved.favorites.filter(id => toolById(id))
                : ['trend_line', 'horizontal_line', 'measure', 'long_position'],
            magnet: ['off', 'weak', 'strong'].includes(saved.magnet) ? saved.magnet : 'off',
            keepDrawing: saved.keepDrawing === true,
            treeOpen: saved.treeOpen === true,
        }
    } catch {
        return {
            favorites: ['trend_line', 'horizontal_line', 'measure', 'long_position'],
            magnet: 'off',
            keepDrawing: false,
            treeOpen: false
        }
    }
}

function timeframeSeconds(timeframe) {
    const fixed = {
        '1m': 60, '5m': 300, '15m': 900, '30m': 1800,
        '1h': 3600, '4h': 14400, '8h': 28800, '12h': 43200,
        '1d': 86400, '1w': 604800,
    }
    return fixed[timeframe] || 60
}

function shiftByBars(timestamp, bars, timeframe) {
    if (timeframe === '1M') {
        const date = new Date(timestamp * 1000)
        const day = date.getUTCDate()
        date.setUTCDate(1)
        date.setUTCMonth(date.getUTCMonth() + bars)
        const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
        date.setUTCDate(Math.min(day, lastDay))
        return Math.floor(date.getTime() / 1000)
    }
    return timestamp + bars * timeframeSeconds(timeframe)
}

class DrawingSeriesPrimitive {
    constructor(paint) {
        this.paint = paint
        this.requestChartUpdate = null
        this.view = {
            update: () => {
            },
            renderer: () => ({
                draw: target => target.useMediaCoordinateSpace(({context, mediaSize}) => {
                    this.paint(context, mediaSize)
                }),
            }),
            zOrder: () => 'top',
        }
    }

    attached(parameter) {
        this.chart = parameter.chart
        this.series = parameter.series
        this.requestChartUpdate = parameter.requestUpdate
    }

    detached() {
        this.requestChartUpdate = null
        this.chart = null
        this.series = null
    }

    paneViews() {
        return [this.view]
    }

    updateAllViews() {
        // The view is invalidated with every chart update. Its renderer recalculates
        // time/price coordinates at paint time, avoiding stale pixel coordinates.
        this.view.update()
    }

    requestUpdate() {
        this.requestChartUpdate?.()
    }
}

export default {
    activate(context) {
        const {chart, series, container, market, notify, logger} = context
        if (!chart || !series || typeof series.attachPrimitive !== 'function') {
            throw new Error('Drawing Tools requires Lightweight Charts v5 Series Primitive support.')
        }

        const preferences = readPreferences()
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
        let renderQueued = false
        let toastTimer = 0
        let history = []
        let historyIndex = -1
        let suppressHistory = false
        let loadToken = 0
        const saveTimers = new Map()
        const saveStates = new Map()
        const eventCleanups = []

        const root = element('div', 'td-root')
        const rail = element('div', 'td-rail')
        const flyout = element('section', 'td-flyout')
        const floating = element('div', 'td-floating')
        const objectTree = element('aside', 'td-tree')
        const contextMenu = element('div', 'td-context-menu')
        const toast = element('div', 'td-toast')
        // Drawing toolbar and flyout are now managed by LeftToolbar.vue.
// Only contextual drawing controls remain on the chart.
        root.append(
            floating,
            objectTree,
            contextMenu,
            toast
        )
        container.append(root)

        const styleTag = element('style', 'td-style')
        styleTag.textContent = `
      .td-root{position:absolute;inset:0;z-index:30;pointer-events:none;direction:ltr;color:#d1d4dc;font:12px Inter,Arial,sans-serif;user-select:none}
      .td-rail{position:absolute;left:8px;top:54px;bottom:10px;width:44px;display:flex;flex-direction:column;align-items:center;gap:4px;padding:5px 3px;background:#171b26f2;border:1px solid #303642;border-radius:8px;box-shadow:0 5px 18px #0007;pointer-events:auto;backdrop-filter:blur(8px)}
      .td-rail-btn{width:36px;height:36px;display:grid;place-items:center;border:1px solid transparent;border-radius:5px;background:transparent;color:#aeb4c0;font-size:18px;cursor:pointer;position:relative}.td-rail-btn:hover{background:#292f3d;color:#fff}.td-rail-btn.active{background:#223557;border-color:#416aa5;color:#e9f1ff}.td-rail-sep{height:1px;width:25px;background:#343b49;margin:3px 0}.td-spacer{flex:1}
      .td-flyout{position:absolute;left:60px;top:54px;width:276px;max-height:min(76vh,650px);overflow:auto;padding:10px;background:#1c212d;border:1px solid #394252;border-radius:8px;box-shadow:0 12px 36px #0009;display:none;pointer-events:auto;direction:rtl;backdrop-filter:blur(12px)}.td-flyout.open{display:block}.td-head{display:flex;justify-content:space-between;align-items:center;margin:0 0 8px;padding:0 2px 9px;border-bottom:1px solid #333b49;font-weight:700;color:#f0f3fa}.td-sub{font-size:10px;color:#818b9b;font-weight:400}.td-tool-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px}.td-tool-row{display:flex;align-items:center;gap:3px;min-width:0}.td-tool{flex:1;min-width:0;display:flex;align-items:center;gap:8px;min-height:38px;padding:6px 7px;border:1px solid transparent;border-radius:5px;background:transparent;color:#c2c8d2;text-align:right;cursor:pointer}.td-tool:hover{background:#292f3b;border-color:#3d4656;color:#fff}.td-tool.active{background:#20375b;border-color:#426da9;color:#f4f8ff}.td-tool-icon{width:23px;height:23px;display:grid;place-items:center;border-radius:4px;background:#2b3341;color:#e0b84b;font-size:15px;flex-shrink:0}.td-tool-label{flex:1;line-height:1.35}.td-favorite{width:22px;height:25px;border:0;background:transparent;color:#687386;cursor:pointer;font-size:14px;padding:0}.td-favorite.on{color:#f0c44b}.td-empty{padding:16px 8px;color:#788395;text-align:center;line-height:1.8}.td-flyout-foot{display:flex;gap:6px;margin-top:9px;padding-top:8px;border-top:1px solid #333b49}.td-small{flex:1;padding:6px 7px;border:1px solid #3b4555;border-radius:5px;background:#262d3a;color:#cbd2de;cursor:pointer}
      .td-floating{position:absolute;display:none;align-items:center;gap:5px;padding:6px;background:#202633f5;border:1px solid #485366;border-radius:7px;box-shadow:0 6px 24px #0009;pointer-events:auto;direction:ltr;white-space:nowrap;z-index:35}.td-floating.open{display:flex}.td-color{width:27px;height:27px;padding:1px;border:1px solid #4d586a;border-radius:4px;background:#222;cursor:pointer}.td-select{height:28px;padding:0 6px;background:#2a3140;border:1px solid #465164;border-radius:4px;color:#e0e5ed;font-size:11px}.td-float-btn{height:28px;min-width:29px;padding:0 6px;border:1px solid transparent;border-radius:4px;background:transparent;color:#c5ccd8;cursor:pointer}.td-float-btn:hover{background:#353f50}.td-float-btn.danger:hover{color:#ff8888;background:#512d35}.td-sep{height:22px;width:1px;background:#465063;margin:0 2px}
      .td-tree{position:absolute;right:10px;top:10px;bottom:10px;width:258px;display:none;flex-direction:column;background:#1c212df5;border:1px solid #394252;border-radius:8px;box-shadow:0 9px 30px #0008;pointer-events:auto;direction:rtl;overflow:hidden;z-index:32}.td-tree.open{display:flex}.td-tree-head{display:flex;align-items:center;justify-content:space-between;padding:10px;border-bottom:1px solid #343c4a;font-weight:700}.td-tree-list{overflow:auto;flex:1;padding:6px}.td-tree-row{display:flex;align-items:center;gap:4px;padding:5px;border-radius:5px;cursor:pointer;border:1px solid transparent}.td-tree-row:hover{background:#2b3240}.td-tree-row.selected{background:#22375a;border-color:#3a629b}.td-tree-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#d7dce5;font-size:11px}.td-tree-mini{width:25px;height:25px;border:0;border-radius:4px;background:transparent;color:#a6afbd;cursor:pointer}.td-tree-mini:hover{background:#3a4353;color:white}.td-tree-foot{padding:8px;border-top:1px solid #343c4a;color:#7f8a9a;font-size:10px}
      .td-context{position:absolute;z-index:50;display:none;min-width:155px;padding:5px;background:#202633;border:1px solid #485366;border-radius:6px;box-shadow:0 8px 24px #0009;pointer-events:auto;direction:rtl}.td-context.open{display:block}.td-context-item{display:block;width:100%;padding:8px 10px;border:0;border-radius:4px;background:transparent;color:#d4dbe6;text-align:right;cursor:pointer}.td-context-item:hover{background:#344155}.td-context-item.danger{color:#ff9999}
      .td-toast{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:none;padding:7px 12px;border:1px solid #465064;border-radius:6px;background:#1e2532f5;color:#dbe2ed;pointer-events:none;box-shadow:0 4px 20px #0008;z-index:60}.td-toast.show{display:block}@media(max-width:720px){.td-flyout{width:226px}.td-tree{width:220px;right:6px}.td-rail{left:5px}}
    `
        container.append(styleTag)

        const railButtons = new Map()
        const selected = () => drawings.find(item => item.localId === selectedId) || null
        let requestPrimitiveUpdate = () => {
        }

        function showToast(message) {
            toast.textContent = message
            toast.classList.add('show')
            clearTimeout(toastTimer)
            toastTimer = setTimeout(() => toast.classList.remove('show'), 2200)
        }

        function savePreferences() {
            try {
                localStorage.setItem(PREFS_KEY, JSON.stringify({
                    favorites: preferences.favorites,
                    magnet,
                    keepDrawing,
                    treeOpen
                }))
            } catch { /* storage may be disabled */
            }
        }

        function requestRender() {
            if (renderQueued || destroyed) return
            renderQueued = true
            requestAnimationFrame(() => {
                renderQueued = false
                requestPrimitiveUpdate()
                positionFloating()
            })
        }

        function addEvent(target, name, handler, options) {
            target.addEventListener(name, handler, options)
            eventCleanups.push(() => target.removeEventListener(name, handler, options))
        }

        function setModeButtonStates() {
            const cursor = railButtons.get('cursor')
            if (cursor) cursor.classList.toggle('active', !activeTool && !activeGroup)
        }

        function buildRail() {
            const cursor = actionButton('اشاره‌گر و حرکت نمودار', '↖', 'td-rail-btn')
            cursor.addEventListener('click', () => {
                activeTool = null;
                pendingPoints = [];
                previewPoint = null;
                closeFlyout();
                requestRender();
                showToast('حالت اشاره‌گر')
            })
            rail.append(cursor);
            railButtons.set('cursor', cursor)
            for (const group of GROUPS) {
                const button = actionButton(group.label, group.icon, 'td-rail-btn')
                button.addEventListener('click', () => {
                    if (activeGroup === group.id && flyout.classList.contains('open')) closeFlyout()
                    else openGroup(group.id)
                })
                rail.append(button);
                railButtons.set(group.id, button)
            }
            rail.append(element('div', 'td-rail-sep'))
            const keep = actionButton('ادامه رسم (Keep Drawing)', '♧', 'td-rail-btn')
            keep.classList.toggle('active', keepDrawing)
            keep.addEventListener('click', () => {
                keepDrawing = !keepDrawing;
                keep.classList.toggle('active', keepDrawing);
                savePreferences();
                showToast(keepDrawing ? 'ادامه رسم فعال' : 'ادامه رسم غیرفعال')
            })
            rail.append(keep)
            const magnetButton = actionButton('آهنربا: خاموش', '⌁', 'td-rail-btn')
            magnetButton.classList.toggle('active', magnet !== 'off')
            magnetButton.addEventListener('click', () => {
                magnet = magnet === 'off' ? 'weak' : magnet === 'weak' ? 'strong' : 'off'
                magnetButton.classList.toggle('active', magnet !== 'off')
                magnetButton.title = `آهنربا: ${magnet === 'off' ? 'خاموش' : magnet === 'weak' ? 'ضعیف' : 'قوی'}`
                savePreferences();
                showToast(magnetButton.title)
            })
            rail.append(magnetButton)
            const treeButton = actionButton('مدیریت اشیاء', '☷', 'td-rail-btn')
            treeButton.classList.toggle('active', treeOpen)
            treeButton.addEventListener('click', () => {
                treeOpen = !treeOpen;
                objectTree.classList.toggle('open', treeOpen);
                treeButton.classList.toggle('active', treeOpen);
                savePreferences()
            })
            rail.append(treeButton)
            const undoButton = actionButton('بازگشت (Ctrl+Z)', '↶', 'td-rail-btn')
            undoButton.addEventListener('click', undo);
            rail.append(undoButton)
            const redoButton = actionButton('انجام مجدد (Ctrl+Y)', '↷', 'td-rail-btn')
            redoButton.addEventListener('click', redo);
            rail.append(redoButton)
            rail.append(element('div', 'td-spacer'))
            const clearButton = actionButton('پاک کردن ترسیم‌های نماد', '⌫', 'td-rail-btn')
            clearButton.addEventListener('click', clearAll);
            rail.append(clearButton)
        }

        function closeFlyout() {
            flyout.classList.remove('open')
            activeGroup = null
            for (const [id, button] of railButtons) button.classList.toggle('active', id === 'cursor' && !activeTool)
        }

        function buildToolRow(tool) {
            const row = element('div', 'td-tool-row')
            const button = element('button', `td-tool${activeTool === tool.id ? ' active' : ''}`)
            button.type = 'button';
            button.title = tool.label
            button.append(element('span', 'td-tool-icon', tool.icon), element('span', 'td-tool-label', tool.label))
            button.addEventListener('click', () => {
                activeTool = tool.id;
                pendingPoints = [];
                previewPoint = null;
                selectedId = null
                for (const node of flyout.querySelectorAll('.td-tool')) node.classList.remove('active')
                button.classList.add('active')
                closeFloating();
                requestRender()
                showToast(`${tool.label} · ${tool.points === 1 ? 'یک نقطه' : `${tool.points} نقطه`}`)
                if (!keepDrawing) closeFlyout()
            })
            const favorite = element('button', `td-favorite${preferences.favorites.includes(tool.id) ? ' on' : ''}`, '★')
            favorite.type = 'button';
            favorite.title = 'افزودن به علاقه‌مندی‌ها'
            favorite.addEventListener('click', event => {
                event.stopPropagation()
                const index = preferences.favorites.indexOf(tool.id)
                if (index >= 0) preferences.favorites.splice(index, 1)
                else preferences.favorites.push(tool.id)
                savePreferences();
                openGroup(activeGroup)
            })
            row.append(button, favorite)
            return row
        }

        function openGroup(groupId) {
            activeGroup = groupId
            flyout.replaceChildren()
            const group = GROUPS.find(item => item.id === groupId)
            if (!group) return
            const heading = element('div', 'td-head')
            heading.append(element('span', '', group.label), element('span', 'td-sub', 'Drawing Tools'))
            flyout.append(heading)
            const grid = element('div', 'td-tool-grid')
            const groupTools = groupId === 'favorites'
                ? TOOLS.filter(tool => preferences.favorites.includes(tool.id))
                : TOOLS.filter(tool => tool.group === groupId)
            if (!groupTools.length) grid.append(element('div', 'td-empty', 'ابزاری در علاقه‌مندی‌ها نیست. از ستاره کنار ابزارها استفاده کن.'))
            else for (const tool of groupTools) grid.append(buildToolRow(tool))
            flyout.append(grid)
            const footer = element('div', 'td-flyout-foot')
            const cancel = element('button', 'td-small', 'لغو رسم')
            cancel.addEventListener('click', () => {
                activeTool = null;
                pendingPoints = [];
                previewPoint = null;
                closeFlyout();
                requestRender()
            })
            const keep = element('button', 'td-small', keepDrawing ? 'Keep: روشن' : 'Keep: خاموش')
            keep.addEventListener('click', () => {
                keepDrawing = !keepDrawing;
                keep.textContent = keepDrawing ? 'Keep: روشن' : 'Keep: خاموش';
                savePreferences()
            })
            footer.append(cancel, keep);
            flyout.append(footer)
            flyout.classList.add('open')
            for (const [id, button] of railButtons) button.classList.toggle('active', id === groupId)
        }

        // ----- Coordinate conversion: anchors are market time/price, never pixels. -----
        function dataBounds() {
            const data = series.data()
            if (!data.length) return null
            return {first: data[0], last: data[data.length - 1]}
        }

        function fractionalMonthDistance(fromSeconds, toSeconds) {
            if (fromSeconds === toSeconds) return 0

            let whole = monthDistance(fromSeconds, toSeconds)

            let anchor = shiftByBars(
                fromSeconds,
                whole,
                '1M'
            )

            if (toSeconds >= fromSeconds) {
                if (anchor > toSeconds) {
                    whole -= 1
                }

                const lower = shiftByBars(
                    fromSeconds,
                    whole,
                    '1M'
                )

                const upper = shiftByBars(
                    fromSeconds,
                    whole + 1,
                    '1M'
                )

                return whole + (toSeconds - lower) / (upper - lower)
            }

            if (anchor < toSeconds) {
                whole += 1
            }

            const lower = shiftByBars(
                fromSeconds,
                whole - 1,
                '1M'
            )

            const upper = shiftByBars(
                fromSeconds,
                whole,
                '1M'
            )

            return (whole - 1) + (toSeconds - lower) / (upper - lower)
        }

        function barsBetweenTimes(from, to, timeframe) {
            if (timeframe === '1M') {
                return fractionalMonthDistance(from, to)
            }

            return (to - from) / timeframeSeconds(timeframe)
        }

        function shiftByFractionalBars(timestamp, bars, timeframe) {
            const whole = Math.floor(bars)
            const fraction = bars - whole

            const lower = shiftByBars(
                timestamp,
                whole,
                timeframe
            )

            if (fraction === 0) {
                return lower
            }

            const upper = shiftByBars(
                timestamp,
                whole + 1,
                timeframe
            )

            return lower + (upper - lower) * fraction
        }

        /**
         * Convert a fractional logical index to its real market timestamp.
         * Never round the logical position to the nearest candle.
         */
        function timeAtLogical(logical) {
            if (!finite(logical)) return null

            const data = series.data()

            if (!data.length) return null

            const scale = chart.timeScale()

            const firstTime = normalizeTime(data[0].time)
            const lastTime = normalizeTime(data[data.length - 1].time)

            if (firstTime === null || lastTime === null) {
                return null
            }

            const firstIndex = scale.timeToIndex(data[0].time, true)
            const lastIndex = scale.timeToIndex(data[data.length - 1].time, true)

            if (firstIndex === null || lastIndex === null) {
                return null
            }

            // Extrapolate into the future or past without rounding.
            if (logical < firstIndex) {
                return shiftByFractionalBars(
                    firstTime,
                    logical - firstIndex,
                    market.timeframe
                )
            }

            if (logical > lastIndex) {
                return shiftByFractionalBars(
                    lastTime,
                    logical - lastIndex,
                    market.timeframe
                )
            }

            const lowerIndex = Math.floor(logical)
            const upperIndex = Math.ceil(logical)

            const lower = series.dataByIndex(lowerIndex, -1)
            const upper = series.dataByIndex(upperIndex, 1)

            if (!lower) {
                return upper ? normalizeTime(upper.time) : null
            }

            const lowerTime = normalizeTime(lower.time)

            if (lowerTime === null) return null

            if (!upper || lowerIndex === upperIndex) {
                return lowerTime
            }

            const upperTime = normalizeTime(upper.time)

            if (upperTime === null) return null

            const fraction =
                (logical - lowerIndex) /
                (upperIndex - lowerIndex)

            return lowerTime + (upperTime - lowerTime) * fraction
        }


        function logicalAtTime(time) {
            if (!finite(time)) return null

            const data = series.data()
            if (!data.length) return null

            const scale = chart.timeScale()

            const firstTime = normalizeTime(data[0].time)
            const lastTime = normalizeTime(data[data.length - 1].time)

            if (firstTime === null || lastTime === null) return null

            const firstIndex = scale.timeToIndex(data[0].time, true)
            const lastIndex = scale.timeToIndex(data[data.length - 1].time, true)

            if (firstIndex === null || lastIndex === null) return null

            // Preserve the fractional position after the final candle.
            if (time > lastTime) {
                return lastIndex + barsBetweenTimes(
                    lastTime,
                    time,
                    market.timeframe
                )
            }

            // Preserve the fractional position before the first candle.
            if (time < firstTime) {
                return firstIndex + barsBetweenTimes(
                    firstTime,
                    time,
                    market.timeframe
                )
            }

            // Find the two candle timestamps surrounding the anchor.
            let low = 0
            let high = data.length - 1

            while (low <= high) {
                const middle = Math.floor((low + high) / 2)
                const middleTime = normalizeTime(data[middle].time)

                if (middleTime === null) return null

                if (middleTime === time) {
                    return scale.timeToIndex(data[middle].time, true)
                }

                if (middleTime < time) {
                    low = middle + 1
                } else {
                    high = middle - 1
                }
            }

            const left = data[Math.max(0, high)]
            const right = data[Math.min(data.length - 1, low)]

            if (!left || !right) return null

            const leftTime = normalizeTime(left.time)
            const rightTime = normalizeTime(right.time)

            if (
                leftTime === null ||
                rightTime === null ||
                rightTime === leftTime
            ) {
                return null
            }

            const leftIndex = scale.timeToIndex(left.time, true)
            const rightIndex = scale.timeToIndex(right.time, true)

            if (leftIndex === null || rightIndex === null) return null

            const fraction = (time - leftTime) / (rightTime - leftTime)

            return leftIndex + (rightIndex - leftIndex) * fraction
        }

        function timeToX(time) {
            const logical = logicalAtTime(time)

            if (logical === null) return null

            const coordinate = chart.timeScale().logicalToCoordinate(logical)

            return coordinate === null ? null : coordinate
        }

        function monthDistance(fromSeconds, toSeconds) {
            const from = new Date(fromSeconds * 1000), to = new Date(toSeconds * 1000)
            return (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth()
        }

        function pointFromEvent(event, useMagnet = true) {
    const rect = container.getBoundingClientRect()

    const x = event.clientX - rect.left
    const y = event.clientY - rect.top

    const scale = chart.timeScale()
    const width = scale.width()

    if (
        x < 0 ||
        y < 0 ||
        x > width ||
        y > container.clientHeight
    ) {
        return null
    }

    // اول مختصات منطقی و دقیق محل کلیک را محاسبه می‌کنیم.
    const logical = scale.coordinateToLogical(x)

    // زمان را از موقعیت دقیق روی محور افقی به دست می‌آوریم.
    const logicalTime = finite(logical)
        ? timeAtLogical(logical)
        : null

    // فقط در صورت ناموفق بودن محاسبه اصلی، از زمان نزدیک‌ترین کندل استفاده می‌کنیم.
    const directTime = normalizeTime(
        scale.coordinateToTime(x)
    )

    const time = logicalTime ?? directTime

    const price = series.coordinateToPrice(y)

    if (!finite(time) || !finite(price)) {
        return null
    }

    const point = {
        time,
        price,
    }

    return useMagnet
        ? snapPoint(point, x, y)
        : point
}

        function pointToPixel(point) {
            if (!point) return null
            const x = timeToX(point.time)
            const y = series.priceToCoordinate(point.price)
            if (x === null || y === null || !finite(x) || !finite(y)) return null
            return {x, y}
        }

        function snapPoint(point, x, y) {
            if (magnet === 'off') return point
            const logical = chart.timeScale().coordinateToLogical(x)
            if (logical === null) return point
            const bar = series.dataByIndex(Math.round(logical), -1) || series.dataByIndex(Math.round(logical), 1)
            if (!bar || !('open' in bar)) return point
            const values = magnet === 'strong' ? [bar.open, bar.high, bar.low, bar.close] : [bar.close]
            let candidate = null, bestDistance = magnet === 'strong' ? 42 : 12
            for (const price of values) {
                const py = series.priceToCoordinate(price)
                if (py === null) continue
                const distance = Math.abs(py - y)
                if (distance < bestDistance) {
                    candidate = price;
                    bestDistance = distance
                }
            }
            return {time: normalizeTime(bar.time) ?? point.time, price: candidate ?? point.price}
        }

        // ----- Live series primitive rendering -----
        function drawLine(ctx, a, b, style, extend = 'none', width) {
            if (!a || !b) return
            let x1 = a.x, y1 = a.y, x2 = b.x, y2 = b.y
            const chartWidth = width
            if (extend === 'right') {
                if (Math.abs(x2 - x1) < 0.001) y2 = b.y >= a.y ? container.clientHeight : 0
                else {
                    const slope = (y2 - y1) / (x2 - x1);
                    y2 = y1 + slope * (chartWidth - x1);
                    x2 = chartWidth
                }
            } else if (extend === 'both') {
                if (Math.abs(x2 - x1) < 0.001) {
                    x1 = x2;
                    y1 = 0;
                    y2 = container.clientHeight
                } else {
                    const slope = (y2 - y1) / (x2 - x1);
                    const intercept = y1 - slope * x1;
                    x1 = 0;
                    y1 = intercept;
                    x2 = chartWidth;
                    y2 = intercept + slope * chartWidth
                }
            }
            ctx.save()
            ctx.globalAlpha = style.opacity ?? 1
            ctx.strokeStyle = style.color || DEFAULT_STYLE.color
            ctx.lineWidth = style.width || DEFAULT_STYLE.width
            ctx.setLineDash(style.lineStyle === 'dashed' ? [7, 5] : style.lineStyle === 'dotted' ? [2, 4] : [])
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            ctx.restore()
        }

        function drawRect(ctx, a, b, style, fill = true) {
            if (!a || !b) return
            const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
            ctx.save();
            ctx.globalAlpha = style.opacity ?? 1;
            ctx.strokeStyle = style.color || DEFAULT_STYLE.color;
            ctx.lineWidth = style.width || 2
            if (fill) {
                ctx.fillStyle = style.fill || DEFAULT_STYLE.fill;
                ctx.fillRect(x, y, w, h)
            }
            ctx.strokeRect(x, y, w, h);
            ctx.restore()
        }

        function drawLabel(ctx, text, x, y, color = '#e0e5ed') {
            ctx.save();
            ctx.font = '11px Arial'
            const width = ctx.measureText(text).width
            ctx.fillStyle = '#1b202b';
            ctx.fillRect(x + 7, y - 19, width + 10, 17)
            ctx.fillStyle = color;
            ctx.fillText(text, x + 12, y - 7);
            ctx.restore()
        }

        function drawObject(ctx, item, mediaSize, preview = false) {
            if (item.is_visible === false) return
            const anchors = item.geometry?.points || []
            const points = preview && previewPoint ? [...anchors, previewPoint] : anchors
            const pixel = points.map(pointToPixel)
            const [a, b, c] = pixel
            const style = {...DEFAULT_STYLE, ...(item.style || {})}
            if (item.localId === selectedId) {
                for (const p of pixel) if (p) {
                    ctx.save();
                    ctx.fillStyle = '#fff';
                    ctx.strokeStyle = '#2962ff';
                    ctx.lineWidth = 1.5
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                    ctx.restore()
                }
            }
            const width = chart.timeScale().width()
            switch (item.tool_id) {
                case 'horizontal_line':
                    if (a) drawLine(ctx, {x: 0, y: a.y}, {x: width, y: a.y}, style, 'none', width);
                    break
                case 'vertical_line':
                    if (a) drawLine(ctx, {x: a.x, y: 0}, {x: a.x, y: mediaSize.height}, style, 'none', width);
                    break
                case 'cross_line':
                    if (a) {
                        drawLine(ctx, {x: 0, y: a.y}, {x: width, y: a.y}, style, 'none', width);
                        drawLine(ctx, {x: a.x, y: 0}, {x: a.x, y: mediaSize.height}, style, 'none', width)
                    }
                    break
                case 'horizontal_ray':
                    if (a) drawLine(ctx, a, {x: width, y: a.y}, style, 'none', width);
                    break
                case 'line':
                    if (a && b) drawLine(ctx, a, b, style, 'both', width);
                    break
                case 'ray':
                    if (a && b) drawLine(ctx, a, b, style, 'right', width);
                    break
                case 'segment':
                case 'trend_line':
                    if (a && b) drawLine(ctx, a, b, style, 'none', width);
                    break
                case 'measure':
                    if (a && b) {
                        drawLine(ctx, a, b, style, 'none', width)
                        const delta = points[1].price - points[0].price
                        const percent = points[0].price ? delta / points[0].price * 100 : 0
                        const seconds = Math.abs(points[1].time - points[0].time)
                        drawLabel(ctx, `${delta >= 0 ? '+' : ''}${formatPrice(delta)} · ${percent.toFixed(2)}% · ${seconds}s`, b.x, b.y, style.color)
                    }
                    break
                case 'price_range':
                    if (a && b) {
                        drawRect(ctx, {x: a.x, y: b.y}, {x: b.x, y: a.y}, style);
                        drawLabel(ctx, formatPrice(Math.abs(points[1].price - points[0].price)), b.x, b.y, style.color)
                    }
                    break
                case 'date_range':
                    if (a && b) {
                        const x = Math.min(a.x, b.x), w = Math.abs(b.x - a.x);
                        ctx.save();
                        ctx.fillStyle = style.fill;
                        ctx.globalAlpha = style.opacity ?? 1;
                        ctx.fillRect(x, 0, w, mediaSize.height);
                        ctx.strokeStyle = style.color;
                        ctx.strokeRect(x, 0, w, mediaSize.height);
                        ctx.restore()
                    }
                    break
                case 'date_price_range':
                    if (a && b) drawRect(ctx, a, b, style);
                    break
                case 'long_position':
                case 'short_position':
                    if (a && b && c) {
                        const left = Math.min(a.x, b.x, c.x), right = Math.max(a.x, b.x, c.x),
                            boxWidth = Math.max(14, right - left)
                        const profitTop = Math.min(a.y, c.y), profitHeight = Math.abs(c.y - a.y)
                        const riskTop = Math.min(a.y, b.y), riskHeight = Math.abs(b.y - a.y)
                        ctx.save();
                        ctx.fillStyle = item.tool_id === 'long_position' ? 'rgba(38,166,154,.22)' : 'rgba(239,83,80,.22)';
                        ctx.fillRect(left, profitTop, boxWidth, profitHeight)
                        ctx.fillStyle = 'rgba(239,83,80,.18)';
                        ctx.fillRect(left, riskTop, boxWidth, riskHeight)
                        ctx.strokeStyle = style.color;
                        ctx.lineWidth = style.width;
                        ctx.strokeRect(left, Math.min(profitTop, riskTop), boxWidth, Math.max(profitTop + profitHeight, riskTop + riskHeight) - Math.min(profitTop, riskTop));
                        ctx.restore()
                        const risk = Math.abs(points[0].price - points[1].price),
                            reward = Math.abs(points[2].price - points[0].price)
                        drawLabel(ctx, `${item.tool_id === 'long_position' ? 'LONG' : 'SHORT'} · R/R ${risk ? (reward / risk).toFixed(2) : '—'}`, left, Math.min(profitTop, riskTop), style.color)
                    }
                    break
                case 'text':
                    if (a) {
                        ctx.save();
                        ctx.globalAlpha = style.opacity ?? 1;
                        ctx.font = `${style.fontSize || 14}px Arial`;
                        ctx.fillStyle = style.color;
                        ctx.fillText(item.geometry.text || 'متن', a.x, a.y);
                        ctx.restore()
                    }
                    break
            }
        }

        function paintPrimitive(ctx, mediaSize) {
            if (destroyed) return
            ctx.save()
            ctx.beginPath();
            ctx.rect(0, 0, chart.timeScale().width(), mediaSize.height);
            ctx.clip()
            for (const item of drawings) drawObject(ctx, item, mediaSize)
            if (activeTool && previewPoint) {
                const preview = {
                    localId: '__preview__',
                    tool_id: activeTool,
                    geometry: {points: [...pendingPoints]},
                    style: DEFAULT_STYLE,
                    is_visible: true
                }
                drawObject(ctx, preview, mediaSize, true)
                const current = pointToPixel(previewPoint)
                if (current) {
                    ctx.save();
                    ctx.strokeStyle = '#8fa2bf';
                    ctx.lineWidth = 1;
                    ctx.setLineDash([3, 4])
                    ctx.beginPath();
                    ctx.moveTo(current.x, 0);
                    ctx.lineTo(current.x, mediaSize.height);
                    ctx.moveTo(0, current.y);
                    ctx.lineTo(chart.timeScale().width(), current.y);
                    ctx.stroke();
                    ctx.restore()
                }
            }
            ctx.restore()
        }

        const primitive = new DrawingSeriesPrimitive(paintPrimitive)
        series.attachPrimitive(primitive)
        requestPrimitiveUpdate = () => primitive.requestUpdate()

        // ----- Debounced, serialized persistence -----
        function payloadFor(item) {
            return {
                exchange: item.exchange || market.exchange,
                symbol: item.symbol || market.symbol,
                timeframe: item.timeframe || market.timeframe,

                tool_id: item.tool_id,
                geometry: item.geometry,
                style: item.style || DEFAULT_STYLE,

                is_visible: item.is_visible !== false,
                is_locked: item.is_locked === true,
                z_index: item.z_index || 0,
            }
        }

        function scheduleSave(item) {
            if (!item) return
            const key = item.localId
            item.revision = (item.revision || 0) + 1
            if (saveTimers.has(key)) clearTimeout(saveTimers.get(key))
            saveTimers.set(key, setTimeout(() => {
                saveTimers.delete(key)
                void persistLatest(item)
            }, 550))
            showToast('تغییرات در صف ذخیره خودکار…')
        }

        async function persistLatest(item) {
            const key = item.localId

            let state = saveStates.get(key)

            if (!state) {
                state = {
                    running: false,
                    promise: null,
                }

                saveStates.set(key, state)
            }

            if (state.running) {
                return state.promise
            }

            state.running = true

            state.promise = (async () => {
                try {
                    let savedRevision = item.savedRevision || 0

                    do {
                        const revision = item.revision || 0
                        const snapshot = clone(item)

                        const isNew = !snapshot.id

                        let response = await fetch(
                            isNew
                                ? '/api/drawings'
                                : `/api/drawings/${snapshot.id}`,
                            {
                                method: isNew ? 'POST' : 'PATCH',

                                headers: {
                                    'Content-Type': 'application/json',
                                },

                                body: JSON.stringify(
                                    isNew
                                        ? payloadFor(snapshot)
                                        : {
                                            geometry: snapshot.geometry,
                                            style: snapshot.style,
                                            is_visible: snapshot.is_visible,
                                            is_locked: snapshot.is_locked,
                                            z_index: snapshot.z_index,
                                        }
                                ),
                            }
                        )

                        if (!isNew && response.status === 404) {
                            response = await fetch('/api/drawings', {
                                method: 'POST',

                                headers: {
                                    'Content-Type': 'application/json',
                                },

                                body: JSON.stringify(payloadFor(snapshot)),
                            })
                        }

                        if (!response.ok) {
                            throw new Error(
                                `${response.status} ${await response.text()}`
                            )
                        }

                        if (isNew || response.status === 201) {
                            const saved = await response.json()

                            item.id = saved.id
                            item.created_at = saved.created_at
                            item.updated_at = saved.updated_at

                            for (const frame of history) {
                                const historic = frame.find(
                                    entry => entry.localId === key
                                )

                                if (historic && !historic.id) {
                                    historic.id = saved.id
                                }
                            }
                        }

                        // Only mark the exact successfully saved revision as saved.
                        savedRevision = revision
                        item.savedRevision = revision

                    } while (
                        (item.revision || 0) > savedRevision &&
                        !destroyed
                        )

                    showToast('ترسیم ذخیره شد')

                } catch (error) {
                    logger.error('[drawing-tools] save failed', error)

                    notify(
                        'ابزارهای رسم',
                        'ذخیره ترسیم ناموفق بود؛ اتصال API و جدول drawings را بررسی کن.',
                        'error'
                    )

                    showToast('ذخیره ناموفق بود؛ ترسیم محلی باقی ماند')

                } finally {
                    state.running = false
                    state.promise = null

                    // Do not mark an unsuccessful revision as saved.
                }
            })()

            return state.promise
        }

        async function flushPendingSaves() {
            const pending = new Map()

            // Stop all debounce timers and collect their drawings.
            for (const [key, timer] of saveTimers) {
                clearTimeout(timer)
                saveTimers.delete(key)

                const item = drawings.find(
                    value => value.localId === key
                )

                if (item) {
                    pending.set(key, item)
                }
            }

            // Also include already-running or unsaved requests.
            for (const item of drawings) {
                const revision = item.revision || 0
                const savedRevision = item.savedRevision || 0
                const state = saveStates.get(item.localId)

                if (
                    revision > savedRevision ||
                    state?.running
                ) {
                    pending.set(item.localId, item)
                }
            }

            // Wait until all current save operations complete.
            await Promise.all(
                Array.from(pending.values()).map(
                    item => persistLatest(item)
                )
            )
        }

        async function loadDrawings() {
            const token = ++loadToken
            try {
                const query = new URLSearchParams({
                    exchange: market.exchange,
                    symbol: market.symbol,
                    timeframe: market.timeframe
                })
                const response = await fetch(`/api/drawings?${query}`, {cache: 'no-store'})
                if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
                const result = await response.json()
                if (destroyed || token !== loadToken) return
                drawings = (result.drawings || []).map(item => ({
                    ...item,
                    localId: item.id,
                    geometry: normalizeGeometry(item.geometry),
                    revision: 0
                }))
                history = [clone(drawings)];
                historyIndex = 0
                renderTree();
                requestRender()
                showToast(`${drawings.length} ترسیم بارگذاری شد`)
            } catch (error) {
                logger.error('[drawing-tools] load failed', error)
                notify('ابزارهای رسم', 'بارگذاری ترسیم‌ها ناموفق بود؛ جدول drawings را بررسی کن.', 'error')
            }
        }

        function normalizeGeometry(value) {
            const geometry = value && typeof value === 'object'
                ? value
                : {}

            const points = Array.isArray(geometry.points)
                ? geometry.points
                    .map(point => {
                        if (!point || !finite(point.time) || !finite(point.price)) {
                            return null
                        }

                        const time = normalizeTime(point.time)

                        if (time === null) return null

                        return {
                            time,
                            price: point.price,
                        }
                    })
                    .filter(Boolean)
                : []

            return {
                ...geometry,
                version: geometry.version || 1,
                points,
            }
        }

        // ----- Selection, hit testing, and live pointer preview -----
        function distanceToSegment(point, a, b) {
            const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy
            if (!length) return Math.hypot(point.x - a.x, point.y - a.y)
            const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length))
            return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy)
        }

        function segmentsFor(item, pixels) {
            const [a, b, c] = pixels, width = chart.timeScale().width(), height = container.clientHeight
            if (!a) return []
            switch (item.tool_id) {
                case 'horizontal_line':
                    return [[{x: 0, y: a.y}, {x: width, y: a.y}]]
                case 'vertical_line':
                    return [[{x: a.x, y: 0}, {x: a.x, y: height}]]
                case 'cross_line':
                    return [[{x: 0, y: a.y}, {x: width, y: a.y}], [{x: a.x, y: 0}, {x: a.x, y: height}]]
                case 'horizontal_ray':
                    return [[a, {x: width, y: a.y}]]
                case 'line':
                case 'ray':
                case 'segment':
                case 'trend_line':
                case 'measure':
                    return b ? [[a, b]] : []
                case 'price_range':
                case 'date_price_range':
                    return b ? [[{x: a.x, y: b.y}, {x: b.x, y: b.y}], [{x: b.x, y: b.y}, {x: b.x, y: a.y}], [{
                        x: b.x,
                        y: a.y
                    }, {x: a.x, y: a.y}], [{x: a.x, y: a.y}, {x: a.x, y: b.y}]] : []
                case 'date_range':
                    return b ? [[{x: a.x, y: 0}, {x: a.x, y: height}], [{x: b.x, y: 0}, {x: b.x, y: height}]] : []
                case 'long_position':
                case 'short_position':
                    return b && c ? [[a, b], [a, c], [b, c]] : []
                default:
                    return []
            }
        }

        function hitTest(pixel) {
            let best = null, bestDistance = 9
            for (const item of [...drawings].reverse()) {
                if (item.is_visible === false) continue
                const pixels = (item.geometry.points || []).map(pointToPixel)
                for (let index = 0; index < pixels.length; index++) {
                    const point = pixels[index]
                    if (!point) continue
                    const distance = Math.hypot(pixel.x - point.x, pixel.y - point.y)
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = {item, anchorIndex: index, body: false}
                    }
                }
                if (best?.item === item) continue
                for (const [a, b] of segmentsFor(item, pixels)) {
                    const distance = distanceToSegment(pixel, a, b)
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = {item, anchorIndex: null, body: true}
                    }
                }
                if (item.tool_id === 'text' && pixels[0]) {
                    const width = Math.max(22, String(item.geometry.text || 'متن').length * (item.style?.fontSize || 14) * .62)
                    if (pixel.x >= pixels[0].x - 4 && pixel.x <= pixels[0].x + width && pixel.y >= pixels[0].y - 22 && pixel.y <= pixels[0].y + 6) best = {
                        item,
                        anchorIndex: null,
                        body: true
                    }
                }
            }
            return best
        }

        function eventPixel(event) {
            const rect = container.getBoundingClientRect()
            return {x: event.clientX - rect.left, y: event.clientY - rect.top}
        }

        function pushHistory() {
            if (suppressHistory) return
            history = history.slice(0, historyIndex + 1)
            history.push(clone(drawings))
            if (history.length > 100) history.shift()
            historyIndex = history.length - 1
        }

        function beginDraw(event) {
            const point = pointFromEvent(event)
            if (!point) return
            event.preventDefault();
            event.stopPropagation()
            pointerState = {kind: 'draw', start: point, pointerId: event.pointerId}
            container.setPointerCapture?.(event.pointerId)
            previewPoint = point
            requestRender()
        }

        function beginSelect(event) {
            const pixel = eventPixel(event)
            const hit = hitTest(pixel)
            if (!hit) {
                selectedId = null;
                closeFloating();
                renderTree();
                requestRender()
                return
            }
            event.preventDefault();
            event.stopPropagation()
            selectedId = hit.item.localId
            const point = pointFromEvent(event, false)
            if (point && !hit.item.is_locked) {
                pointerState = {
                    kind: 'move',
                    item: hit.item,
                    start: point,
                    original: clone(hit.item.geometry),
                    anchorIndex: hit.anchorIndex
                }
                container.setPointerCapture?.(event.pointerId)
            }
            renderTree();
            renderFloating();
            requestRender()
        }

        function onPointerDown(event) {
            if (event.target.closest('.td-root')) return
            if (activeTool) beginDraw(event)
            else beginSelect(event)
        }

        function onPointerMove(event) {
            if (event.target.closest('.td-root')) return
            if (!pointerState) {
                if (activeTool) {
                    previewPoint = pointFromEvent(event)
                    requestRender()
                }
                return
            }
            const point = pointFromEvent(event, pointerState.kind !== 'move' || magnet !== 'off')
            if (!point) return
            if (pointerState.kind === 'draw') {
                previewPoint = point
                requestRender()
            } else if (pointerState.kind === 'move') {
                event.preventDefault();
                event.stopPropagation()
                const state = pointerState
                const dt = point.time - state.start.time, dp = point.price - state.start.price
                const sourcePoints = state.original.points || []
                const nextPoints = sourcePoints.map((anchor, index) => {
                    if (state.anchorIndex !== null && state.anchorIndex !== undefined) {
                        return index === state.anchorIndex ? {time: point.time, price: point.price} : anchor
                    }
                    return {time: anchor.time + dt, price: anchor.price + dp}
                })
                state.item.geometry = {...state.original, points: nextPoints}
                state.item.revision = (state.item.revision || 0) + 1
                renderFloating();
                requestRender()
            }
        }

        function createDrawing(points) {
            const tool = toolById(activeTool)
            if (!tool || points.length < tool.points) return
            let textValue
            if (tool.id === 'text') {
                textValue = window.prompt('متن روی نمودار:', 'یادداشت')
                if (!textValue) {
                    pendingPoints = [];
                    previewPoint = null;
                    requestRender();
                    return
                }
            }
            const item = {
                exchange: market.exchange,
                symbol: market.symbol,
                timeframe: '*',

                localId: `local-${crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`}`,

                tool_id: tool.id,

                geometry: {
                    version: 1,
                    points: clone(points),
                    ...(textValue ? {text: textValue} : {})
                },

                style: {...DEFAULT_STYLE},

                is_visible: true,
                is_locked: false,

                z_index: drawings.length,

                revision: 1,
                savedRevision: 0,
            }
            drawings.push(item);
            selectedId = item.localId;
            pushHistory();
            scheduleSave(item)
            pendingPoints = [];
            previewPoint = null
            renderTree();
            renderFloating()
            if (!keepDrawing) {
                activeTool = null
                closeFlyout()
                emitDrawingToolState()
                emitDrawingControlsState()
            }
            requestRender();
            showToast(`${tool.label} ایجاد شد`)
        }

        function onPointerUp(event) {
            if (!pointerState) return
            const state = pointerState;
            pointerState = null
            if (state.kind === 'move') {
                scheduleSave(state.item);
                pushHistory();
                requestRender();
                return
            }
            if (state.kind === 'draw') {
                const point = pointFromEvent(event) || state.start
                const tool = toolById(activeTool)
                if (!tool) return
                pendingPoints = [...pendingPoints, point]
                previewPoint = point
                if (pendingPoints.length >= tool.points) createDrawing(pendingPoints)
                else {
                    showToast(`نقطه ${pendingPoints.length + 1} از ${tool.points} را انتخاب کن`);
                    requestRender()
                }
            }
        }

        // ----- Object tree, contextual controls and style editor -----
        function closeFloating() {
            floating.classList.remove('open')
        }

        function positionFloating() {
            if (!floating.classList.contains('open')) return
            const item = selected()
            const point = item?.geometry?.points?.[0]
            const pixel = pointToPixel(point)
            if (!pixel) return
            floating.style.left = `${Math.max(60, Math.min(container.clientWidth - 310, pixel.x - 28))}px`
            floating.style.top = `${Math.max(8, Math.min(container.clientHeight - 44, pixel.y - 53))}px`
        }

        function renderFloating() {
            const item = selected();
            floating.replaceChildren()
            if (!item) {
                closeFloating();
                return
            }
            const style = {...DEFAULT_STYLE, ...(item.style || {})}
            const color = document.createElement('input');
            color.type = 'color';
            color.className = 'td-color';
            color.value = /^#[0-9a-f]{6}$/i.test(style.color) ? style.color : '#f0b90b';
            color.title = 'رنگ'
            color.addEventListener('input', () => updateSelectedStyle({color: color.value}));
            floating.append(color)
            const width = document.createElement('select');
            width.className = 'td-select';
            width.title = 'ضخامت'
            for (const value of [1, 2, 3, 4, 5]) {
                const option = document.createElement('option');
                option.value = String(value);
                option.textContent = `${value}px`;
                width.append(option)
            }
            width.value = String(style.width);
            width.addEventListener('change', () => updateSelectedStyle({width: Number(width.value)}));
            floating.append(width)
            const lineStyle = document.createElement('select');
            lineStyle.className = 'td-select';
            lineStyle.title = 'نوع خط'
            for (const [value, label] of [['solid', 'پیوسته'], ['dashed', 'خط‌چین'], ['dotted', 'نقطه‌چین']]) {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = label;
                lineStyle.append(option)
            }
            lineStyle.value = style.lineStyle;
            lineStyle.addEventListener('change', () => updateSelectedStyle({lineStyle: lineStyle.value}));
            floating.append(lineStyle)
            floating.append(element('span', 'td-sep'))
            const lock = actionButton('قفل/بازکردن قفل', item.is_locked ? '🔒' : '⌑', 'td-float-btn');
            lock.classList.toggle('active', item.is_locked);
            lock.addEventListener('click', () => toggleLock(item));
            floating.append(lock)
            const visibility = actionButton('نمایش/مخفی', item.is_visible === false ? '◎' : '◉', 'td-float-btn');
            visibility.addEventListener('click', () => toggleVisibility(item));
            floating.append(visibility)
            const duplicate = actionButton('کپی', '▢', 'td-float-btn');
            duplicate.addEventListener('click', duplicateSelected);
            floating.append(duplicate)
            const remove = actionButton('حذف', '⌫', 'td-float-btn danger');
            remove.addEventListener('click', () => void deleteSelected());
            floating.append(remove)
            floating.classList.add('open');
            positionFloating()
        }

        function updateSelectedStyle(changes) {
            const item = selected();
            if (!item || item.is_locked) return
            item.style = {...item.style, ...changes};
            scheduleSave(item);
            pushHistory();
            requestRender()
        }

        function toggleLock(item) {
            item.is_locked = !item.is_locked;
            scheduleSave(item);
            pushHistory();
            renderTree();
            renderFloating();
            requestRender()
        }

        function toggleVisibility(item) {
            item.is_visible = item.is_visible === false;
            scheduleSave(item);
            pushHistory();
            renderTree();
            requestRender()
        }

        function renderTree() {
            objectTree.replaceChildren()
            const header = element('div', 'td-tree-head')
            header.append(element('span', '', 'مدیریت اشیاء'))
            const close = actionButton('بستن', '×', 'td-tree-mini');
            close.addEventListener('click', () => {
                objectTree.classList.remove('open');
                treeOpen = false;
                savePreferences()
            });
            header.append(close)
            objectTree.append(header)
            const list = element('div', 'td-tree-list')
            if (!drawings.length) list.append(element('div', 'td-empty', 'هنوز ترسیمی وجود ندارد.'))
            for (const item of [...drawings].sort((a, b) => (b.z_index || 0) - (a.z_index || 0))) {
                const row = element('div', `td-tree-row${item.localId === selectedId ? ' selected' : ''}`)
                const eye = actionButton('نمایش/مخفی', item.is_visible === false ? '◎' : '◉', 'td-tree-mini')
                eye.addEventListener('click', event => {
                    event.stopPropagation();
                    toggleVisibility(item)
                })
                const label = element('span', 'td-tree-name', `${toolById(item.tool_id)?.label || item.tool_id}${item.geometry.text ? ` · ${item.geometry.text}` : ''}`)
                const lock = actionButton('قفل', item.is_locked ? '🔒' : '⌑', 'td-tree-mini')
                lock.addEventListener('click', event => {
                    event.stopPropagation();
                    toggleLock(item)
                })
                row.append(eye, label, lock)
                row.addEventListener('click', () => {
                    selectedId = item.localId;
                    renderTree();
                    renderFloating();
                    requestRender()
                })
                list.append(row)
            }
            objectTree.append(list, element('div', 'td-tree-foot', `${drawings.length} شیء · ${market.symbol}`))
            objectTree.classList.toggle('open', treeOpen)
        }

        async function duplicateSelected() {
            const item = selected();
            if (!item) return
            const copy = {
                ...clone(item), id: undefined,
                localId: `local-${crypto.randomUUID?.() || Date.now()}`,
                geometry: {
                    ...clone(item.geometry),
                    points: (item.geometry.points || []).map(point => ({
                        ...point,
                        time: shiftByBars(point.time, 2, market.timeframe)
                    }))
                },
                is_locked: false, z_index: drawings.length, revision: 1,
            }
            drawings.push(copy);
            selectedId = copy.localId;
            pushHistory();
            scheduleSave(copy);
            renderTree();
            renderFloating();
            requestRender()
        }

        async function deleteSelected() {
            const item = selected();
            if (!item) return
            if (item.is_locked) {
                showToast('ترسیم قفل است');
                return
            }
            const timer = saveTimers.get(item.localId)
            if (timer) {
                clearTimeout(timer);
                saveTimers.delete(item.localId)
            }
            await persistLatest(item)
            if (item.id) {
                try {
                    const response = await fetch(`/api/drawings/${item.id}`, {method: 'DELETE'})
                    if (!response.ok && response.status !== 404) throw new Error(await response.text())
                } catch (error) {
                    logger.error('[drawing-tools] delete failed', error);
                    notify('ابزارهای رسم', 'حذف ترسیم ناموفق بود.', 'error');
                    return
                }
            }
            drawings = drawings.filter(entry => entry.localId !== item.localId)
            selectedId = null;
            pushHistory();
            renderTree();
            renderFloating();
            requestRender()
        }

        async function clearAll() {
            if (!drawings.length || !window.confirm(`تمام ${drawings.length} ترسیم این نماد حذف شود؟`)) return
            const previous = [...drawings]
            for (const item of previous) {
                const timer = saveTimers.get(item.localId)
                if (timer) {
                    clearTimeout(timer);
                    saveTimers.delete(item.localId)
                }
                await persistLatest(item)
                if (item.id) {
                    try {
                        await fetch(`/api/drawings/${item.id}`, {method: 'DELETE'})
                    } catch (error) {
                        logger.error('[drawing-tools] bulk delete failed', error)
                    }
                }
            }
            drawings = [];
            selectedId = null;
            pushHistory();
            renderTree();
            renderFloating();
            requestRender()
        }

        async function reconcileHistory(before, after) {
            const beforeMap = new Map(before.map(item => [item.localId, item]))
            const afterMap = new Map(after.map(item => [item.localId, item]))
            for (const [key, oldItem] of beforeMap) {
                if (!afterMap.has(key) && oldItem.id) {
                    try {
                        await fetch(`/api/drawings/${oldItem.id}`, {method: 'DELETE'})
                    } catch (error) {
                        logger.error('[drawing-tools] history delete failed', error)
                    }
                }
            }
            for (const item of after) {
                const previous = beforeMap.get(item.localId)
                if (!previous || JSON.stringify(previous) !== JSON.stringify(item)) {
                    const liveItem = drawings.find(value => value.localId === item.localId)
                    if (liveItem) scheduleSave(liveItem)
                }
            }
        }

        function restoreHistory(index) {
            if (index < 0 || index >= history.length || index === historyIndex) return
            const before = clone(drawings), next = clone(history[index])
            suppressHistory = true;
            drawings = next;
            historyIndex = index;
            suppressHistory = false
            selectedId = null;
            renderTree();
            renderFloating();
            requestRender();
            void reconcileHistory(before, next)
        }

        function undo() {
            restoreHistory(historyIndex - 1)
        }

        function redo() {
            restoreHistory(historyIndex + 1)
        }

        // ----- Context menu and keyboard -----
        function closeContextMenu() {
            contextMenu.classList.remove('open')
        }

        function onContextMenu(event) {
            if (event.target.closest('.td-root')) return
            const pixel = eventPixel(event), hit = hitTest(pixel)
            if (!hit) return
            event.preventDefault();
            selectedId = hit.item.localId;
            renderTree();
            renderFloating();
            contextMenu.replaceChildren()
            const options = [
                ['کپی ترسیم', duplicateSelected],
                [hit.item.is_locked ? 'بازکردن قفل' : 'قفل کردن', () => toggleLock(hit.item)],
                [hit.item.is_visible === false ? 'نمایش' : 'مخفی کردن', () => toggleVisibility(hit.item)],
                ['حذف', deleteSelected, true],
            ]
            for (const [title, action, danger] of options) {
                const button = element('button', `td-context-item${danger ? ' danger' : ''}`, title)
                button.addEventListener('click', () => {
                    void action();
                    closeContextMenu()
                })
                contextMenu.append(button)
            }
            const rect = container.getBoundingClientRect()
            contextMenu.style.left = `${Math.max(56, Math.min(event.clientX - rect.left, rect.width - 175))}px`
            contextMenu.style.top = `${Math.max(8, Math.min(event.clientY - rect.top, rect.height - 160))}px`
            contextMenu.classList.add('open')
        }

        function onKeyDown(event) {
            const tag = document.activeElement?.tagName
            if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return
            if (event.key === 'Escape') {
                activeTool = null
                pendingPoints = []
                previewPoint = null

                closeFlyout()
                closeContextMenu()

                requestRender()
                emitDrawingControlsState()

                return
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
                event.preventDefault();
                event.shiftKey ? redo() : undo();
                return
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
                event.preventDefault();
                redo();
                return
            }
            if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
                event.preventDefault();
                void deleteSelected()
            }
        }

        function onOutsidePointer(event) {
            if (!event.target.closest('.td-flyout') && !event.target.closest('.td-rail-btn')) closeFlyout()
            if (!event.target.closest('.td-context')) closeContextMenu()
        }

        //
        // function buildUI() {
        //     // Keep Drawing
        //     const keep = actionButton(
        //         'Keep Drawing',
        //         '♧',
        //         'td-rail-btn'
        //     )
        //
        //     keep.classList.toggle('active', keepDrawing)
        //
        //     keep.addEventListener('click', () => {
        //         keepDrawing = !keepDrawing
        //         keep.classList.toggle('active', keepDrawing)
        //         savePreferences()
        //
        //         showToast(
        //             keepDrawing
        //                 ? 'ادامه رسم فعال'
        //                 : 'ادامه رسم غیرفعال'
        //         )
        //     })
        //
        //     rail.append(keep)
        //
        //     // Magnet
        //     const magnet = actionButton(
        //         'Magnet',
        //         '⌁',
        //         'td-rail-btn'
        //     )
        //
        //     magnet.classList.toggle(
        //         'active',
        //         preferences.magnet !== 'off'
        //     )
        //
        //     magnet.addEventListener('click', () => {
        //         preferences.magnet = magnetModeNext()
        //
        //         magnet.classList.toggle(
        //             'active',
        //             preferences.magnet !== 'off'
        //         )
        //
        //         magnet.title = `Magnet ${preferences.magnet}`
        //
        //         savePreferences()
        //         showToast(magnet.title)
        //     })
        //
        //     rail.append(magnet)
        //
        //     // Object Tree
        //     const tree = actionButton(
        //         'Object Tree',
        //         '☷',
        //         'td-rail-btn'
        //     )
        //
        //     tree.classList.toggle('active', treeOpen)
        //
        //     tree.addEventListener('click', () => {
        //         treeOpen = !treeOpen
        //
        //         objectTree.classList.toggle('open', treeOpen)
        //         tree.classList.toggle('active', treeOpen)
        //
        //         savePreferences()
        //     })
        //
        //     rail.append(tree)
        //
        //     // Undo
        //     const undoButton = actionButton(
        //         'Undo',
        //         '↶',
        //         'td-rail-btn'
        //     )
        //
        //     undoButton.addEventListener('click', undo)
        //     rail.append(undoButton)
        //
        //     // Redo
        //     const redoButton = actionButton(
        //         'Redo',
        //         '↷',
        //         'td-rail-btn'
        //     )
        //
        //     redoButton.addEventListener('click', redo)
        //     rail.append(redoButton)
        //
        //     rail.append(element('div', 'td-spacer'))
        //
        //     // Clear drawings
        //     const clear = actionButton(
        //         'Remove all drawings',
        //         '⌫',
        //         'td-rail-btn'
        //     )
        //
        //     clear.addEventListener(
        //         'click',
        //         () => void clearAll()
        //     )
        //
        //     rail.append(clear)
        // }

        function magnetModeNext() {
            magnet = magnet === 'off' ? 'weak' : magnet === 'weak' ? 'strong' : 'off'
            return magnet
        }

        function handlePointerDown(event) {
            if (event.target.closest('.td-root')) return
            if (activeTool) {
                beginDraw(event);
                return
            }
            beginSelect(event)
        }

        function emitDrawingToolState() {
            window.dispatchEvent(
                new CustomEvent('trade:drawing-tool-state', {
                    detail: {
                        toolId: activeTool,
                    },
                })
            )
        }

        function emitDrawingControlsState() {
            window.dispatchEvent(
                new CustomEvent('trade:drawing-controls-state', {
                    detail: {
                        activeTool,
                        keepDrawing,
                        magnet,
                        treeOpen,
                    },
                })
            )
        }

        function onExternalDrawingToolSelect(event) {
            const toolId = event.detail?.toolId

            // Pointer mode
            if (
                toolId === null ||
                toolId === undefined ||
                toolId === ''
            ) {
                activeTool = null
                pendingPoints = []
                previewPoint = null
                pointerState = null

                closeFloating()
                closeFlyout()

                requestRender()
                emitDrawingControlsState()

                return
            }

            const tool = toolById(toolId)

            if (!tool) {
                logger.warn(
                    '[drawing-tools] unknown tool:',
                    toolId
                )
                return
            }

            activeTool = tool.id

            pendingPoints = []
            previewPoint = null
            pointerState = null
            selectedId = null

            closeFloating()
            closeFlyout()

            requestRender()
            showToast(`${tool.label} انتخاب شد`)

            emitDrawingControlsState()
        }

        function onExternalDrawingAction(event) {
            const action = event.detail?.action

            switch (action) {
                case 'undo':
                    undo()
                    break

                case 'redo':
                    redo()
                    break

                case 'toggle-keep-drawing':
                    keepDrawing = !keepDrawing
                    savePreferences()

                    showToast(
                        keepDrawing
                            ? 'ادامه رسم فعال شد'
                            : 'ادامه رسم غیرفعال شد'
                    )
                    break

                case 'cycle-magnet':
                    preferences.magnet = magnetModeNext()
                    savePreferences()

                    showToast(`Magnet: ${magnet}`)
                    break

                case 'toggle-object-tree':
                    treeOpen = !treeOpen

                    renderTree()
                    objectTree.classList.toggle('open', treeOpen)

                    savePreferences()
                    break

                case 'clear-all':
                    void clearAll()
                    break

                default:
                    logger.warn(
                        '[drawing-tools] unknown action:',
                        action
                    )
                    return
            }

            emitDrawingControlsState()
        }

        function cleanup() {
            if (destroyed) return
            const pending = [...saveTimers.keys()]
            for (const timer of saveTimers.values()) clearTimeout(timer)
            saveTimers.clear()
            for (const key of pending) {
                const item = drawings.find(value => value.localId === key)
                if (item) void persistLatest(item)
            }
            destroyed = true
            for (const remove of eventCleanups.splice(0)) remove()
            chart.timeScale().unsubscribeVisibleLogicalRangeChange(requestRender)
            series.detachPrimitive(primitive)
            clearTimeout(toastTimer)
            root.remove();
            styleTag.remove()
        }

        renderTree()
        objectTree.classList.toggle('open', treeOpen)
        loadDrawings()

        addEvent(container, 'pointerdown', handlePointerDown, true)
        addEvent(container, 'pointermove', onPointerMove, true)
        addEvent(container, 'pointerup', onPointerUp, true)
        addEvent(container, 'pointercancel', onPointerUp, true)
        addEvent(container, 'contextmenu', onContextMenu, true)
        addEvent(document, 'pointerdown', onOutsidePointer, true)
        addEvent(window, 'keydown', onKeyDown)
        addEvent(
            window,
            'trade:drawing-tool-select',
            onExternalDrawingToolSelect
        )

        addEvent(
            window,
            'trade:drawing-action',
            onExternalDrawingAction
        )
        chart.timeScale().subscribeVisibleLogicalRangeChange(requestRender)
        chart.timeScale().subscribeVisibleTimeRangeChange(requestRender)
        chart.timeScale().subscribeSizeChange(requestRender)
        emitDrawingControlsState()
        activeSessions.set(context, {
            flushPendingSaves,
        })
        context.onDispose(cleanup)
        return cleanup
    },

    async deactivate(context) {
        const session = activeSessions.get(context)

        if (!session) return

        try {
            await session.flushPendingSaves()
        } finally {
            activeSessions.delete(context)
        }
    },
}
