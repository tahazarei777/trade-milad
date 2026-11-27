<template>
  <div class="tv-layout">
    <!-- نوار ابزار عمودی سمت چپ (ابزارهای رسم) -->
    <aside class="tv-toolbar-left">
      <button v-for="tool in drawingTools" :key="tool.id" class="tool-btn" :title="tool.name">
        {{ tool.icon }}
      </button>
    </aside>

    <!-- ناحیهٔ اصلی چارت -->
    <main class="tv-main">
      <div class="tv-topbar">
        <!-- نوار بالای چارت: نماد، قیمت، تایم‌فریم و غیره -->
        <div class="symbol-info">
          <span class="symbol">{{ market.symbol }}</span>
          <span class="price" :class="priceChangeClass">{{ lastPrice }}</span>
        </div>
        <div class="timeframe-buttons">
          <button v-for="tf in timeframes" :key="tf" @click="changeTimeframe(tf)">{{ tf }}</button>
        </div>
      </div>

      <div class="tv-chart-area">
        <TradingViewChart :candles="formattedCandles" />
      </div>
    </main>

    <!-- پنل واچ‌لیست سمت راست -->
    <aside class="tv-watchlist">
      <h3>Watchlist</h3>
      <ul>
        <li v-for="item in watchlist" :key="item.symbol">{{ item.symbol }} – {{ item.price }}</li>
      </ul>
    </aside>
  </div>
</template>
<style>
.tv-layout {
  display: grid;
  grid-template-columns: 48px 1fr 240px; /* ستون ابزار، چارت، واچ‌لیست */
  height: 100vh;
  background: #131722;
  color: #d1d4dc;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.tv-toolbar-left {
  background: #1e222d;
  border-right: 1px solid #2a2e39;
  display: flex;
  flex-direction: column;
  padding: 8px 0;
  gap: 4px;
}

.tool-btn {
  background: transparent;
  border: none;
  color: #d1d4dc;
  width: 40px;
  height: 40px;
  margin: 0 auto;
  border-radius: 4px;
  cursor: pointer;
  font-size: 18px;
}
.tool-btn:hover {
  background: #2a2e39;
}

.tv-main {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tv-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 16px;
  background: #1e222d;
  border-bottom: 1px solid #2a2e39;
}

.symbol {
  font-weight: 600;
  margin-right: 12px;
}
.price {
  font-size: 16px;
  font-weight: 500;
}
.price.up { color: #26a69a; }
.price.down { color: #ef5350; }

.timeframe-buttons {
  display: flex;
  gap: 2px;
}
.timeframe-buttons button {
  background: transparent;
  border: none;
  color: #d1d4dc;
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
}
.timeframe-buttons button:hover {
  background: #2a2e39;
}

.tv-chart-area {
  flex: 1;
  position: relative;
}

.tv-watchlist {
  background: #1e222d;
  border-left: 1px solid #2a2e39;
  padding: 12px;
  overflow-y: auto;
}
.tv-watchlist h3 {
  margin: 0 0 12px;
  font-size: 14px;
  color: #787b86;
}
.tv-watchlist ul {
  list-style: none;
  padding: 0;
  margin: 0;
}
.tv-watchlist li {
  padding: 6px 0;
  border-bottom: 1px solid #2a2e39;
  font-size: 13px;
}
</style>