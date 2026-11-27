export default {
  async activate(ctx) {
    this._ctx = ctx; this._lines = [];
    const { data } = await ctx.http.get('/alerts', { params: { symbol: ctx.market.symbol } });
    data.alerts.forEach(a => this._lines.push(this._line(ctx, a.price)));
    this._onClick = (param) => {
      if (!param.point) return;
      const price = ctx.series.coordinateToPrice(param.point.y);
      if (price == null) return;
      ctx.http.post('/alerts', { symbol: ctx.market.symbol, price });
      this._lines.push(this._line(ctx, price));
    };
    ctx.chart.subscribeClick(this._onClick);
  },
  _line(ctx, price) {
    return ctx.series.createPriceLine({ price, color: '#f0b90b', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '⏰' });
  },
  deactivate(ctx) {
    if (this._onClick) ctx.chart.unsubscribeClick(this._onClick);
    (this._lines || []).forEach(l => ctx.series.removePriceLine(l));
    this._lines = [];
  },
};