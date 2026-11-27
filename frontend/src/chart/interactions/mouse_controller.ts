import type { ChartEngine } from '../engine/chart_engine'

type Region = 'chart' | 'price' | 'time' | 'none'

export class MouseController {
  private canvas: HTMLCanvasElement
  private engine: ChartEngine
  private isDragging = false
  private dragRegion: Region = 'none'
  private lastX = 0
  private lastY = 0
  private disposed = false

  constructor(canvas: HTMLCanvasElement, engine: ChartEngine) {
    this.canvas = canvas
    this.engine = engine
    this.attach()
  }

  private attach(): void {
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false })
    this.canvas.addEventListener('mousedown', this.onMouseDown)
    this.canvas.addEventListener('mousemove', this.onMouseMove)
    this.canvas.addEventListener('mouseleave', this.onMouseLeave)
    this.canvas.addEventListener('dblclick', this.onDoubleClick)
    this.canvas.addEventListener('contextmenu', this.onContextMenu)
    window.addEventListener('mouseup', this.onMouseUp)
  }

  private getCanvasPos(e: MouseEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  private detectRegion(x: number, y: number): Region {
    const layout = this.engine.getLayout()
    if (x >= layout.priceAxisX) {
      if (y >= layout.timeAxisY) return 'none'
      return 'price'
    }
    if (y >= layout.timeAxisY) return 'time'
    return 'chart'
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    const { x, y } = this.getCanvasPos(e)
    const region = this.detectRegion(x, y)
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15

    if (region === 'price') {
      this.engine.zoomY(y, factor)
    } else {
      this.engine.zoomX(x, factor)
    }
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return
    const { x, y } = this.getCanvasPos(e)
    const region = this.detectRegion(x, y)
    if (region === 'none') return

    this.isDragging = true
    this.dragRegion = region
    this.lastX = x
    this.lastY = y
    this.canvas.style.cursor = 'grabbing'
  }

  private onMouseMove = (e: MouseEvent): void => {
    const { x, y } = this.getCanvasPos(e)

    if (this.isDragging) {
      const dx = x - this.lastX
      const dy = y - this.lastY
      this.lastX = x
      this.lastY = y

      if (this.dragRegion === 'price') {
        this.engine.zoomY(y, dy > 0 ? 0.99 : 1.01)
      } else if (this.dragRegion === 'time') {
        this.engine.zoomX(x, dx > 0 ? 0.99 : 1.01)
      } else {
        this.engine.pan(dx, dy)
      }
      return
    }

    const region = this.detectRegion(x, y)
    if (region === 'chart') {
      this.engine.setCrosshair(true, x, y)
      this.canvas.style.cursor = 'crosshair'
    } else {
      this.engine.setCrosshair(false, 0, 0)
      this.canvas.style.cursor =
        region === 'price' ? 'ns-resize' : 'ew-resize'
    }
  }

  private onMouseUp = (): void => {
    this.isDragging = false
    this.dragRegion = 'none'
    this.canvas.style.cursor = 'crosshair'
  }

  private onMouseLeave = (): void => {
    if (!this.isDragging) {
      this.engine.setCrosshair(false, 0, 0)
    }
  }

  private onDoubleClick = (): void => {
    this.engine.resetView()
  }

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.canvas.removeEventListener('wheel', this.onWheel)
    this.canvas.removeEventListener('mousedown', this.onMouseDown)
    this.canvas.removeEventListener('mousemove', this.onMouseMove)
    this.canvas.removeEventListener('mouseleave', this.onMouseLeave)
    this.canvas.removeEventListener('dblclick', this.onDoubleClick)
    this.canvas.removeEventListener('contextmenu', this.onContextMenu)
    window.removeEventListener('mouseup', this.onMouseUp)
  }
}