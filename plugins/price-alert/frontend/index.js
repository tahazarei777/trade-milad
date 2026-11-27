const PRICE_LINE_OPTIONS = {
  color: '#f0b90b',
  lineWidth: 1,
  lineStyle: 2,
  axisLabelVisible: true,
  title: '⏰',
}

export default {
  async activate(ctx) {
    this._ctx = ctx
    this._alerts = []
    this._lines = new Map()
    this._clickHandler = null
    this._stopMarketUpdates = null

    const { data } = await ctx.http.get('/alerts', {
      params: {
        exchange: ctx.market.exchange,
        symbol: ctx.market.symbol,
        timeframe: ctx.market.timeframe,
      },
    })

    this._alerts = Array.isArray(data.alerts) ? data.alerts : []
    this._alerts.forEach(alert => this._drawAlert(ctx, alert))

    this._clickHandler = async parameter => {
      if (!parameter?.point || !Number.isFinite(parameter.point.y)) return

      const price = ctx.series.coordinateToPrice(parameter.point.y)
      if (price == null || !Number.isFinite(price) || price <= 0) return

      const lastPrice = ctx.market.lastPrice
      const direction = lastPrice == null || price >= lastPrice ? 'above' : 'below'

      try {
        const response = await ctx.http.post('/alerts', {
          exchange: ctx.market.exchange,
          symbol: ctx.market.symbol,
          timeframe: ctx.market.timeframe,
          price,
          direction,
        })
        const alert = response.data
        this._alerts.push(alert)
        this._drawAlert(ctx, alert)
        ctx.notify(
          'هشدار قیمت ثبت شد',
          `${ctx.market.symbol} · ${Number(alert.price).toLocaleString()} · ${direction === 'above' ? 'عبور رو به بالا' : 'عبور رو به پایین'}`,
          'success',
        )
      } catch (error) {
        ctx.logger.error('Could not create price alert', error)
        ctx.notify('ثبت هشدار ناموفق بود', 'ارتباط با سرور یا ذخیره‌سازی هشدار مشکل دارد.', 'error')
      }
    }

    ctx.chart.subscribeClick(this._clickHandler)
    this._stopMarketUpdates = ctx.onMarketUpdate((candle, previous) => {
      void this._checkAlerts(ctx, candle, previous)
    })
  },

  _drawAlert(ctx, alert) {
    if (!alert?.id || this._lines.has(alert.id)) return

    const price = Number(alert.price)
    if (!Number.isFinite(price) || price <= 0) return

    const line = ctx.series.createPriceLine({
      ...PRICE_LINE_OPTIONS,
      price,
      title: alert.direction === 'above' ? '⏰ ↑' : '⏰ ↓',
    })
    this._lines.set(alert.id, line)
  },

  async _checkAlerts(ctx, candle, previous) {
    if (!candle || !Array.isArray(this._alerts)) return

    for (const alert of [...this._alerts]) {
      const target = Number(alert.price)
      if (!Number.isFinite(target)) continue

      const crossed = alert.direction === 'above'
        ? Number(candle.high) >= target && (previous == null || Number(previous.close) < target)
        : Number(candle.low) <= target && (previous == null || Number(previous.close) > target)

      if (!crossed) continue

      try {
        const response = await ctx.http.post(`/alerts/${alert.id}/trigger`)
        if (!response.data?.ok) continue

        const line = this._lines.get(alert.id)
        if (line) {
          ctx.series.removePriceLine(line)
          this._lines.delete(alert.id)
        }
        this._alerts = this._alerts.filter(item => item.id !== alert.id)
        ctx.notify(
          'هشدار قیمت فعال شد',
          `${ctx.market.symbol} به محدودهٔ ${target.toLocaleString()} رسید.`,
          'warning',
        )
      } catch (error) {
        ctx.logger.error(`Could not mark price alert ${alert.id} as triggered`, error)
      }
    }
  },

  async deactivate(ctx) {
    if (this._clickHandler) {
      ctx.chart.unsubscribeClick(this._clickHandler)
    }

    if (this._stopMarketUpdates) {
      this._stopMarketUpdates()
    }

    for (const line of this._lines?.values?.() || []) {
      try {
        ctx.series.removePriceLine(line)
      } catch (error) {
        ctx.logger.debug('Price alert line was already removed', error)
      }
    }

    this._alerts = []
    this._lines = new Map()
    this._clickHandler = null
    this._stopMarketUpdates = null
    this._ctx = null
  },
}
