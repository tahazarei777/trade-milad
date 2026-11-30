<template>
  <div class="rsi-controls" dir="rtl">
    <div class="rsi-list">
      <div v-for="item in settings" :key="item.id" class="rsi-chip">
        <button class="rsi-name" type="button" :class="{ muted: !item.enabled }" @click="item.enabled = !item.enabled">
          <i :style="{ background: item.style.rsiColor }"></i> RSI {{ item.inputs.length }} <small>{{ item.inputs.source.toUpperCase() }}</small>
        </button>
        <button class="rsi-icon" type="button" title="تنظیمات" @click="openSettings(item.id)">⚙</button>
        <button class="rsi-icon danger" type="button" title="حذف" @click="removeIndicator(item.id)">×</button>
      </div>
      <button class="add-rsi" type="button" @click="addIndicator">＋ افزودن RSI</button>
    </div>

    <Teleport to="body">
    <div v-if="editing" class="modal-backdrop" @pointerdown.self="cancelSettings">
      <section class="settings-modal" role="dialog" aria-modal="true" aria-labelledby="rsi-modal-title">
        <header><div><strong id="rsi-modal-title">تنظیمات RSI</strong><small>Relative Strength Index</small></div><button class="close" type="button" @click="cancelSettings">×</button></header>
        <nav class="tabs">
          <button v-for="tab in tabs" :key="tab.id" :class="{ active: activeTab === tab.id }" type="button" @click="activeTab = tab.id">{{ tab.label }}</button>
        </nav>

        <div v-if="activeTab === 'inputs'" class="tab-content">
          <h4>Calculation</h4>
          <label class="row"><span>Timeframe</span><select v-model="current.inputs.timeframe"><option value="chart">Chart</option><option v-for="tf in timeframeOptions" :key="tf" :value="tf" :disabled="timeframeSeconds(tf) < timeframeSeconds(timeframe)">{{ tf }}</option></select></label>
          <label class="row"><span>Gaps</span><input v-model="current.inputs.gaps" type="checkbox"></label>
          <label class="row"><span>Wait for timeframe closes</span><input v-model="current.inputs.waitForClose" type="checkbox"></label>
          <h4>RSI Settings</h4>
          <label class="row"><span>RSI Length</span><input v-model.number="current.inputs.length" type="number" min="1" max="5000"></label>
          <label class="row"><span>Source</span><select v-model="current.inputs.source"><option v-for="s in sources" :key="s" :value="s">{{ s.toUpperCase() }}</option></select></label>
          <label class="row"><span>Calculate Divergence</span><input v-model="current.inputs.divergence" type="checkbox"></label>
          <h4>Smoothing</h4>
          <label class="row"><span>Type</span><select v-model="current.inputs.maType"><option v-for="m in maTypes" :key="m.value" :value="m.value">{{ m.label }}</option></select></label>
          <label class="row" :class="{ disabled: current.inputs.maType === 'none' }"><span>Length</span><input v-model.number="current.inputs.maLength" type="number" min="1" max="5000" :disabled="current.inputs.maType === 'none'"></label>
          <label class="row" :class="{ disabled: current.inputs.maType !== 'sma-bb' }"><span>BB StdDev</span><input v-model.number="current.inputs.bbStdDev" type="number" min="0.001" max="50" step="0.1" :disabled="current.inputs.maType !== 'sma-bb'"></label>
          <p class="hint">برای تایم‌فریم بزرگ‌تر، کندل‌ها از تاریخچه موجود تجمیع می‌شوند. تایم‌فریم کوچک‌تر از چارت قابل بازسازی نیست.</p>
        </div>

        <div v-else-if="activeTab === 'style'" class="tab-content">
          <h4>Plots</h4>
          <div class="style-row"><label><input v-model="current.style.showRsi" type="checkbox"> RSI</label><input v-model="current.style.rsiColor" type="color"><select v-model.number="current.style.rsiWidth"><option :value="1">1 px</option><option :value="2">2 px</option><option :value="3">3 px</option><option :value="4">4 px</option></select><select v-model="current.style.rsiLineStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select><input v-model.number="current.style.rsiOpacity" type="range" min="0" max="100" aria-label="RSI opacity"></div>
          <div class="style-row"><label><input v-model="current.style.showMa" type="checkbox" :disabled="current.inputs.maType === 'none'"> RSI-based MA</label><input v-model="current.style.maColor" type="color"><select v-model.number="current.style.maWidth"><option :value="1">1 px</option><option :value="2">2 px</option><option :value="3">3 px</option><option :value="4">4 px</option></select><select v-model="current.style.maLineStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select><input v-model.number="current.style.maOpacity" type="range" min="0" max="100" aria-label="MA opacity"></div>
          <h4>Levels</h4>
          <div v-for="level in levels" :key="level.key" class="style-row">
            <label><input v-model="current.style[level.key]" type="checkbox"> {{ level.label }}</label>
            <input v-model="current.style[level.color]" type="color"><input v-model.number="current.style[level.value]" type="number" min="0" max="100" aria-label="Level value">
            <select v-model="current.style[level.line]"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select>
          </div>
          <div class="style-row"><label><input v-model="current.style.showBackground" type="checkbox"> RSI Background Fill</label><input v-model="current.style.backgroundColor" type="color"><input v-model.number="current.style.backgroundOpacity" type="range" min="0" max="100"></div><div class="style-row"><label><input v-model="current.style.showOverboughtGradient" type="checkbox"> Overbought Gradient Fill</label><input v-model="current.style.overboughtGradientColor" type="color"><input v-model.number="current.style.overboughtGradientOpacity" type="range" min="0" max="100"></div><div class="style-row"><label><input v-model="current.style.showOversoldGradient" type="checkbox"> Oversold Gradient Fill</label><input v-model="current.style.oversoldGradientColor" type="color"><input v-model.number="current.style.oversoldGradientOpacity" type="range" min="0" max="100"></div><label class="row"><span>Precision</span><select v-model.number="current.style.precision"><option v-for="p in 9" :key="p" :value="p-1">{{ p-1 }}</option></select></label><label class="row"><span>Price scale labels</span><input v-model="current.style.showScaleLabels" type="checkbox"></label><label class="row"><span>Status line values</span><input v-model="current.style.showStatusLine" type="checkbox"></label>
          <h4>Bollinger Bands</h4>
          <div class="style-row"><label><input v-model="current.style.showBollinger" type="checkbox" :disabled="current.inputs.maType !== 'sma-bb'"> Bollinger Bands</label><input v-model="current.style.bbColor" type="color"><select v-model.number="current.style.bbWidth"><option :value="1">1 px</option><option :value="2">2 px</option><option :value="3">3 px</option></select><select v-model="current.style.bbLineStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select><input v-model.number="current.style.bbLineOpacity" type="range" min="0" max="100" aria-label="Bollinger opacity"></div><div class="style-row"><label><input v-model="current.style.showUpperBollinger" type="checkbox" :disabled="current.inputs.maType !== 'sma-bb' || !current.style.showBollinger"> Upper Bollinger Band</label><input v-model="current.style.bbColor" type="color"><span></span></div><div class="style-row"><label><input v-model="current.style.showLowerBollinger" type="checkbox" :disabled="current.inputs.maType !== 'sma-bb' || !current.style.showBollinger"> Lower Bollinger Band</label><input v-model="current.style.bbColor" type="color"><span></span></div>
          <div class="style-row"><label><input v-model="current.style.showBbFill" type="checkbox" :disabled="current.inputs.maType !== 'sma-bb'"> BB Background</label><input v-model.number="current.style.bbOpacity" type="range" min="0" max="100"></div>
        </div>

        <div v-else class="tab-content">
          <h4>Visibility</h4><p class="hint">نمایش RSI را برای دسته‌های تایم‌فریم کنترل کن.</p>
          <div class="visibility">
            <label v-for="v in visibilityOptions" :key="v.key"><input v-model="current.visibility[v.key]" type="checkbox">{{ v.label }}</label>
          </div>
        </div>
        <footer><button type="button" class="reset" @click="resetCurrent">Defaults</button><span></span><button type="button" class="cancel" @click="cancelSettings">Cancel</button><button type="button" class="done" @click="applySettings">OK</button></footer>
      </section>
    </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { BaselineSeries, LineSeries, LineStyle, createSeriesMarkers } from 'lightweight-charts'
import type { IChartApi, ISeriesApi, Time, UTCTimestamp } from 'lightweight-charts'
import type { Candle } from '../types'
import { getCachedChartSettings, saveChartSettings, syncChartSettings } from '../services/chart-settings.service'
import { useChartContextStore } from '../stores/chart_context_store'

type Source = 'open' | 'high' | 'low' | 'close' | 'hl2' | 'hlc3' | 'ohlc4' | 'hlcc4' | 'volume'
type MaType = 'none' | 'sma' | 'sma-bb' | 'ema' | 'rma' | 'wma' | 'vwma'
type VisibilityKey = 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'ranges'
type Point = { time: UTCTimestamp; value: number }
interface Settings {
  id: string; enabled: boolean
  inputs: { timeframe: string; gaps: boolean; waitForClose: boolean; length: number; source: Source; divergence: boolean; maType: MaType; maLength: number; bbStdDev: number }
  style: { showRsi: boolean; rsiColor: string; rsiWidth: number; rsiLineStyle: string; rsiOpacity: number; showMa: boolean; maColor: string; maWidth: number; maLineStyle: string; maOpacity: number; showUpper: boolean; upperValue: number; upperColor: string; upperLine: string; showMiddle: boolean; middleValue: number; middleColor: string; middleLine: string; showLower: boolean; lowerValue: number; lowerColor: string; lowerLine: string; showBackground: boolean; backgroundColor: string; backgroundOpacity: number; showOverboughtGradient: boolean; overboughtGradientColor: string; overboughtGradientOpacity: number; showOversoldGradient: boolean; oversoldGradientColor: string; oversoldGradientOpacity: number; showScaleLabels: boolean; showStatusLine: boolean; precision: number; showBollinger: boolean; showUpperBollinger: boolean; showLowerBollinger: boolean; bbColor: string; bbWidth: number; bbLineStyle: string; bbLineOpacity: number; showBbFill: boolean; bbOpacity: number }
  visibility: Record<VisibilityKey, boolean>
}
type Line = ISeriesApi<'Line'>
type Instance = { rsi: Line; ma: Line; upperBand: Line; lowerBand: Line; background: ISeriesApi<'Baseline'>; bbFillUpper: ISeriesApi<'Baseline'>; bbFillLower: ISeriesApi<'Baseline'>; overboughtGradient: ISeriesApi<'Baseline'>; oversoldGradient: ISeriesApi<'Baseline'>; levels: Array<ReturnType<Line['createPriceLine']>>; markers: ReturnType<typeof createSeriesMarkers<Time>>; divergenceLines: Line[]; pane: number }
const props = defineProps<{ candles: Candle[]; revision: number; timeframe: string }>()
const context = useChartContextStore()
const key = 'trade-milad-rsi-indicators-v2'
const timeframeOptions = ['1s','5s','15s','30s','1m','3m','5m','15m','30m','45m','1h','2h','3h','4h','D','W','M']
const sources: Source[] = ['close','open','high','low','hl2','hlc3','ohlc4','hlcc4','volume']
const maTypes = [{value:'none',label:'None'},{value:'sma',label:'SMA'},{value:'sma-bb',label:'SMA + Bollinger Bands'},{value:'ema',label:'EMA'},{value:'rma',label:'SMMA (RMA)'},{value:'wma',label:'WMA'},{value:'vwma',label:'VWMA'}] as const
const tabs = [{id:'inputs',label:'Inputs'},{id:'style',label:'Style'},{id:'visibility',label:'Visibility'}] as const
const visibilityOptions: Array<{key:VisibilityKey;label:string}> = [{key:'seconds',label:'Seconds'},{key:'minutes',label:'Minutes'},{key:'hours',label:'Hours'},{key:'days',label:'Days'},{key:'weeks',label:'Weeks'},{key:'months',label:'Months'},{key:'ranges',label:'Ranges'}]
const levels = [{key:'showUpper',color:'upperColor',line:'upperLine',value:'upperValue',label:'Upper Band'},{key:'showMiddle',color:'middleColor',line:'middleLine',value:'middleValue',label:'Middle Band'},{key:'showLower',color:'lowerColor',line:'lowerLine',value:'lowerValue',label:'Lower Band'}] as const
function defaults(id: string): Settings {
  return { id, enabled:true, inputs:{timeframe:'chart',gaps:true,waitForClose:false,length:14,source:'close',divergence:false,maType:'sma',maLength:14,bbStdDev:2},
    style:{showRsi:true,rsiColor:'#7e57c2',rsiWidth:2,rsiLineStyle:'solid',rsiOpacity:100,showMa:false,maColor:'#f5a623',maWidth:2,maLineStyle:'solid',maOpacity:100,showUpper:true,upperValue:70,upperColor:'#787b86',upperLine:'solid',showMiddle:true,middleValue:50,middleColor:'#787b86',middleLine:'dotted',showLower:true,lowerValue:30,lowerColor:'#787b86',lowerLine:'solid',showBackground:true,backgroundColor:'#7e57c2',backgroundOpacity:8,showOverboughtGradient:false,overboughtGradientColor:'#f23645',overboughtGradientOpacity:8,showOversoldGradient:false,oversoldGradientColor:'#089981',oversoldGradientOpacity:8,showScaleLabels:true,showStatusLine:true,precision:2,showBollinger:false,showUpperBollinger:true,showLowerBollinger:true,bbColor:'#26a69a',bbWidth:1,bbLineStyle:'solid',bbLineOpacity:100,showBbFill:false,bbOpacity:8},
    visibility:{seconds:true,minutes:true,hours:true,days:true,weeks:true,months:true,ranges:true} }
}
function load(): Settings[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]') as Settings[]
    if (Array.isArray(saved) && saved.length) {
      return saved.map(item => {
        const base = defaults(item.id || crypto.randomUUID())
        return {
          ...base,
          ...item,
          inputs: { ...base.inputs, ...item.inputs },
          style: { ...base.style, ...item.style },
          visibility: { ...base.visibility, ...item.visibility },
        }
      })
    }

    // Migrate the former compact toolbar's RSI settings without losing user choices.
    const legacy = JSON.parse(localStorage.getItem('trade-milad-indicator-settings') || 'null') as {
      rsi?: { enabled?: boolean; period?: number; overbought?: number; oversold?: number }
    } | null
    if (!legacy?.rsi?.enabled) return []

    const item = defaults(crypto.randomUUID())
    item.inputs.length = Math.max(2, Math.min(5000, Number(legacy.rsi.period) || 14))
    item.style.upperValue = Math.max(50, Math.min(100, Number(legacy.rsi.overbought) || 70))
    item.style.lowerValue = Math.max(0, Math.min(50, Number(legacy.rsi.oversold) || 30))
    return [item]
  } catch {
    return []
  }
}
const settings = reactive<Settings[]>(load())
const instances = new Map<string, Instance>()
const editingId = reactive<{value:string|null}>({value:null})
const activeTab = ref<'inputs' | 'style' | 'visibility'>('inputs')
const editingSnapshot = reactive<{value:string}>({value:''})
const editing = computed(() => editingId.value !== null)
const current = computed(() => settings.find(x => x.id === editingId.value) || settings[0] || defaults(''))
const timeframeSeconds = (tf:string):number => { if(tf==='D'||tf==='1D')return 86400;if(tf==='W'||tf==='1W'||tf==='1w')return 604800;if(tf==='M'||tf==='1M')return 2592000;const m=tf.match(/^(\d+)(s|m|h|d|w)$/i);if(!m)return 0;const n=Number(m[1]);const unit=m[2].toLowerCase();return n*(unit==='s'?1:unit==='m'?60:unit==='h'?3600:unit==='d'?86400:604800) }
function group(tf:string):VisibilityKey { if(tf==='W'||tf==='1W'||tf==='1w')return 'weeks';if(tf==='M'||tf==='1M')return 'months';const s=timeframeSeconds(tf);if(!s||s<60)return 'seconds';if(s<3600)return 'minutes';if(s<86400)return 'hours';if(s<604800)return 'days';return 'weeks' }
function time(c:Candle):UTCTimestamp { return Math.floor(c.time>1e10?c.time/1000:c.time) as UTCTimestamp }
function source(c:Candle,s:Source):number { switch(s){case'open':return c.open;case'high':return c.high;case'low':return c.low;case'hl2':return(c.high+c.low)/2;case'hlc3':return(c.high+c.low+c.close)/3;case'ohlc4':return(c.open+c.high+c.low+c.close)/4;case'hlcc4':return(c.high+c.low+2*c.close)/4;case'volume':return c.volume;default:return c.close} }
function aggregate(input:Candle[],target:number,chartTf:number,gaps:boolean,wait:boolean):Candle[] {
  if(!target||target<=chartTf)return input
  const map=new Map<number,Candle>()
  for(const c of input){const t=time(c),bucket=Math.floor(t/target)*target,old=map.get(bucket);if(!old)map.set(bucket,{...c,time:bucket});else{old.high=Math.max(old.high,c.high);old.low=Math.min(old.low,c.low);old.close=c.close;old.volume+=c.volume}}
  let out=[...map.values()].sort((a,b)=>a.time-b.time)
  if(!gaps && out.length && target > chartTf) { const filled:Candle[]=[]; for(const candle of out){ const previous=filled[filled.length-1]; if(previous){ for(let t=time(previous)+target;t<time(candle);t+=target) filled.push({...previous,time:t,open:previous.close,high:previous.close,low:previous.close,close:previous.close,volume:0}) } filled.push(candle) } out=filled }
  if(wait&&out.length&&out[out.length-1].time+target>=time(input[input.length-1])+chartTf)out.pop()
  return out
}
function calculate(candles:Candle[],length:number,src:Source):Point[] {
  if(!Number.isInteger(length)||length<1||candles.length<=length)return[]
  const v=candles.map(c=>source(c,src)),g:number[]=[],l:number[]=[]
  for(let i=1;i<v.length;i++){const d=v[i]-v[i-1];g.push(Math.max(d,0));l.push(Math.max(-d,0))}
  let ag=g.slice(0,length).reduce((a,b)=>a+b,0)/length,al=l.slice(0,length).reduce((a,b)=>a+b,0)/length
  const rsi=()=>ag===0&&al===0?50:al===0?100:ag===0?0:100-100/(1+ag/al)
  const out:Point[]=[{time:time(candles[length]),value:rsi()}]
  for(let i=length+1;i<candles.length;i++){const d=v[i]-v[i-1];ag=(ag*(length-1)+Math.max(d,0))/length;al=(al*(length-1)+Math.max(-d,0))/length;out.push({time:time(candles[i]),value:rsi()})}
  return out
}
function average(values:Point[],candles:Candle[],type:MaType,length:number):Point[] {
  if(type==='none'||length<1)return[]
  const out:Point[]=[];let prev=0
  const volume=new Map(candles.map(c=>[time(c),c.volume]))
  for(let i=length-1;i<values.length;i++){const w=values.slice(i-length+1,i+1);let v=0
    if(type==='sma'||type==='sma-bb')v=w.reduce((a,x)=>a+x.value,0)/length
    else if(type==='ema'||type==='rma'){if(i===length-1)prev=type==='ema'?w[0].value:w.reduce((a,x)=>a+x.value,0)/length;else{const alpha=type==='ema'?2/(length+1):1/length;prev+=(w[w.length-1].value-prev)*alpha}v=prev}
    else if(type==='wma')v=w.reduce((a,x,j)=>a+x.value*(j+1),0)/(length*(length+1)/2)
    else{const weights=w.map(x=>volume.get(x.time)||0),sum=weights.reduce((a,x)=>a+x,0);v=sum?w.reduce((a,x,j)=>a+x.value*weights[j],0)/sum:w.reduce((a,x)=>a+x.value,0)/length}
    out.push({time:values[i].time,value:v})}
  return out
}
function bands(values:Point[],length:number,mult:number){const upper:Point[]=[],lower:Point[]=[];for(let i=length-1;i<values.length;i++){const w=values.slice(i-length+1,i+1),mean=w.reduce((a,x)=>a+x.value,0)/length,sd=Math.sqrt(w.reduce((a,x)=>a+(x.value-mean)**2,0)/length)*mult;upper.push({time:values[i].time,value:mean+sd});lower.push({time:values[i].time,value:mean-sd})}return{upper,lower}}
function divergences(candles:Candle[],values:Point[]) {
  const markers:Array<Record<string,unknown>>=[],bullish:Point[][]=[],bearish:Point[][]=[],left=5,right=5,byTime=new Map(values.map((v,i)=>[v.time,{...v,index:i}]))
  const lows:Array<{i:number;p:number;r:number}>=[],highs:Array<{i:number;p:number;r:number}>=[]
  for(let i=left;i<candles.length-right;i++){const v=byTime.get(time(candles[i]));if(!v)continue;const sample=values.slice(v.index-left,v.index+right+1);if(sample.length!==11)continue
    if(sample.every(x=>x.value>=v.value)&&sample.some(x=>x.value>v.value)){const p=lows[lows.length-1];if(p&&v.index-p.i>=5&&v.index-p.i<=60&&candles[i].low<p.p&&v.value>p.r){markers.push({time:v.time,position:'belowBar',color:'#089981',shape:'arrowUp',text:'Bull'});bullish.push([{time:values[p.i].time,value:p.r},{time:v.time,value:v.value}])}lows.push({i:v.index,p:candles[i].low,r:v.value})}
    if(sample.every(x=>x.value<=v.value)&&sample.some(x=>x.value<v.value)){const p=highs[highs.length-1];if(p&&v.index-p.i>=5&&v.index-p.i<=60&&candles[i].high>p.p&&v.value<p.r){markers.push({time:v.time,position:'aboveBar',color:'#f23645',shape:'arrowDown',text:'Bear'});bearish.push([{time:values[p.i].time,value:p.r},{time:v.time,value:v.value}])}highs.push({i:v.index,p:candles[i].high,r:v.value})}}
  return {markers:markers.sort((a,b)=>Number(a.time)-Number(b.time)),bullish,bearish}
}
function lineStyle(s:string){return s==='dashed'?LineStyle.Dashed:s==='dotted'?LineStyle.Dotted:LineStyle.Solid}
function rgba(hex:string,opacity:number){const value=hex.replace('#','');const n=parseInt(value.length===3?value.split('').map(x=>x+x).join(''):value,16);return 'rgba('+(n>>16)+','+((n>>8)&255)+','+(n&255)+','+opacity+')'}
function create(item:Settings,chart:IChartApi):Instance {
  const pane=chart.panes().length
  const background=chart.addSeries(BaselineSeries,{baseValue:{type:'price',price:30},lineVisible:false,topFillColor1:'rgba(126,87,194,0.08)',topFillColor2:'rgba(126,87,194,0.08)',bottomFillColor1:'rgba(126,87,194,0.08)',bottomFillColor2:'rgba(126,87,194,0.08)',priceLineVisible:false,lastValueVisible:false},pane)
  const bbFillUpper=chart.addSeries(BaselineSeries,{baseValue:{type:'price',price:50},lineVisible:false,topFillColor1:'rgba(38,166,154,0.08)',topFillColor2:'rgba(38,166,154,0.08)',bottomFillColor1:'rgba(38,166,154,0.08)',bottomFillColor2:'rgba(38,166,154,0.08)',priceLineVisible:false,lastValueVisible:false},pane);
  const bbFillLower=chart.addSeries(BaselineSeries,{baseValue:{type:'price',price:50},lineVisible:false,topFillColor1:'rgba(38,166,154,0.08)',topFillColor2:'rgba(38,166,154,0.08)',bottomFillColor1:'rgba(38,166,154,0.08)',bottomFillColor2:'rgba(38,166,154,0.08)',priceLineVisible:false,lastValueVisible:false},pane);
  const overboughtGradient=chart.addSeries(BaselineSeries,{baseValue:{type:'price',price:70},lineVisible:false,topFillColor1:'rgba(242,54,69,0.08)',topFillColor2:'rgba(242,54,69,0.08)',bottomFillColor1:'rgba(242,54,69,0.08)',bottomFillColor2:'rgba(242,54,69,0.08)',priceLineVisible:false,lastValueVisible:false},pane);
  const oversoldGradient=chart.addSeries(BaselineSeries,{baseValue:{type:'price',price:30},lineVisible:false,topFillColor1:'rgba(8,153,129,0.08)',topFillColor2:'rgba(8,153,129,0.08)',bottomFillColor1:'rgba(8,153,129,0.08)',bottomFillColor2:'rgba(8,153,129,0.08)',priceLineVisible:false,lastValueVisible:false},pane);
  const rsi=chart.addSeries(LineSeries,{color:item.style.rsiColor,lineWidth:item.style.rsiWidth as 1|2|3|4,priceLineVisible:false,lastValueVisible:item.style.showStatusLine,crosshairMarkerVisible:true,title:'RSI',autoscaleInfoProvider:()=>({priceRange:{minValue:0,maxValue:100}}),priceFormat:{type:'custom',minMove:0.01,formatter:(v:number)=>v.toFixed(item.style.precision)}},pane)
  const ma=chart.addSeries(LineSeries,{color:item.style.maColor,lineWidth:item.style.maWidth as 1|2|3|4,priceLineVisible:false,lastValueVisible:false,title:'RSI-based MA'},pane)
  const upperBand=chart.addSeries(LineSeries,{color:item.style.bbColor,lineWidth:item.style.bbWidth as 1|2|3,priceLineVisible:false,lastValueVisible:false,title:'Upper Bollinger Band'},pane)
  const lowerBand=chart.addSeries(LineSeries,{color:item.style.bbColor,lineWidth:item.style.bbWidth as 1|2|3,priceLineVisible:false,lastValueVisible:false,title:'Lower Bollinger Band'},pane)
  const levels=[rsi.createPriceLine({price:item.style.upperValue,color:item.style.upperColor,lineWidth:1,lineStyle:lineStyle(item.style.upperLine),axisLabelVisible:true,title:String(item.style.upperValue)}),rsi.createPriceLine({price:item.style.middleValue,color:item.style.middleColor,lineWidth:1,lineStyle:lineStyle(item.style.middleLine),axisLabelVisible:false,title:String(item.style.middleValue)}),rsi.createPriceLine({price:item.style.lowerValue,color:item.style.lowerColor,lineWidth:1,lineStyle:lineStyle(item.style.lowerLine),axisLabelVisible:true,title:String(item.style.lowerValue)})]
  const markers=createSeriesMarkers<Time>(rsi,[])
  rsi.priceScale().applyOptions({autoScale:true,scaleMargins:{top:0.02,bottom:0.02}})
  chart.panes()[pane]?.setHeight(145)
  return{rsi,ma,upperBand,lowerBand,background,bbFillUpper,bbFillLower,overboughtGradient,oversoldGradient,levels,markers,divergenceLines:[],pane}
}
function sync(item:Settings,chart:IChartApi){
  let inst=instances.get(item.id);if(!inst){inst=create(item,chart);instances.set(item.id,inst)}
  const chartSec=timeframeSeconds(props.timeframe)||60,target=item.inputs.timeframe==='chart'?chartSec:timeframeSeconds(item.inputs.timeframe)
  const data=aggregate(props.candles,target,chartSec,item.inputs.gaps,item.inputs.waitForClose),visible=item.enabled&&item.visibility[group(props.timeframe)]
  const rsi=calculate(data,item.inputs.length,item.inputs.source),ma=average(rsi,data,item.inputs.maType,item.inputs.maLength),bb=item.inputs.maType==='sma-bb'?bands(rsi,item.inputs.maLength,item.inputs.bbStdDev):{upper:[],lower:[]}
  inst.rsi.setData(visible&&item.style.showRsi?rsi:[])
  inst.ma.setData(visible&&item.style.showMa&&item.inputs.maType!=='none'?ma:[])
  inst.upperBand.setData(visible&&item.style.showBollinger&&item.style.showUpperBollinger&&item.inputs.maType==='sma-bb'?bb.upper:[])
  inst.lowerBand.setData(visible&&item.style.showBollinger&&item.style.showLowerBollinger&&item.inputs.maType==='sma-bb'?bb.lower:[])
  inst.bbFillUpper.setData(visible&&item.style.showBbFill&&item.inputs.maType==='sma-bb'?bb.upper:[])
  inst.bbFillLower.setData(visible&&item.style.showBbFill&&item.inputs.maType==='sma-bb'?bb.lower:[])
  inst.background.setData(visible&&item.style.showBackground?data.map(c=>({time:time(c),value:item.style.upperValue})):[])
  inst.overboughtGradient.setData(visible&&item.style.showOverboughtGradient?rsi.map(point=>({time:point.time,value:Math.max(item.style.upperValue,point.value)})):[])
  inst.oversoldGradient.setData(visible&&item.style.showOversoldGradient?rsi.map(point=>({time:point.time,value:Math.min(item.style.lowerValue,point.value)})):[])
  inst.bbFillUpper.applyOptions({topFillColor1:rgba(item.style.bbColor,item.style.bbOpacity/100),topFillColor2:rgba(item.style.bbColor,item.style.bbOpacity/100),visible:visible&&item.style.showBbFill&&item.inputs.maType==='sma-bb'})
  inst.bbFillLower.applyOptions({bottomFillColor1:rgba(item.style.bbColor,item.style.bbOpacity/100),bottomFillColor2:rgba(item.style.bbColor,item.style.bbOpacity/100),visible:visible&&item.style.showBbFill&&item.inputs.maType==='sma-bb'})
  inst.rsi.applyOptions({color:rgba(item.style.rsiColor,item.style.rsiOpacity/100),lineWidth:item.style.rsiWidth as 1|2|3|4,lineStyle:lineStyle(item.style.rsiLineStyle),lastValueVisible:item.style.showScaleLabels,title:item.style.showStatusLine?'RSI':'',visible:visible&&item.style.showRsi})
  inst.ma.applyOptions({color:rgba(item.style.maColor,item.style.maOpacity/100),lineWidth:item.style.maWidth as 1|2|3|4,lineStyle:lineStyle(item.style.maLineStyle),lastValueVisible:item.style.showScaleLabels,title:item.style.showStatusLine?'RSI-based MA':'',visible:visible&&item.style.showMa&&item.inputs.maType!=='none'})
  inst.upperBand.applyOptions({color:rgba(item.style.bbColor,item.style.bbLineOpacity/100),lineWidth:item.style.bbWidth as 1|2|3,lineStyle:lineStyle(item.style.bbLineStyle),lastValueVisible:item.style.showScaleLabels,title:item.style.showStatusLine?'Upper Bollinger Band':'',visible:visible&&item.style.showBollinger&&item.style.showUpperBollinger&&item.inputs.maType==='sma-bb'})
  inst.lowerBand.applyOptions({color:rgba(item.style.bbColor,item.style.bbLineOpacity/100),lineWidth:item.style.bbWidth as 1|2|3,lineStyle:lineStyle(item.style.bbLineStyle),lastValueVisible:item.style.showScaleLabels,title:item.style.showStatusLine?'Lower Bollinger Band':'',visible:visible&&item.style.showBollinger&&item.style.showLowerBollinger&&item.inputs.maType==='sma-bb'})
  inst.background.applyOptions({baseValue:{type:'price',price:item.style.lowerValue},topFillColor1:rgba(item.style.backgroundColor,item.style.backgroundOpacity/100),topFillColor2:rgba(item.style.backgroundColor,item.style.backgroundOpacity/100),bottomFillColor1:rgba(item.style.backgroundColor,item.style.backgroundOpacity/100),bottomFillColor2:rgba(item.style.backgroundColor,item.style.backgroundOpacity/100),visible:visible&&item.style.showBackground})
  inst.overboughtGradient.applyOptions({baseValue:{type:'price',price:item.style.upperValue},topFillColor1:rgba(item.style.overboughtGradientColor,item.style.overboughtGradientOpacity/100),topFillColor2:rgba(item.style.overboughtGradientColor,0),visible:visible&&item.style.showOverboughtGradient})
  inst.oversoldGradient.applyOptions({baseValue:{type:'price',price:item.style.lowerValue},bottomFillColor1:rgba(item.style.oversoldGradientColor,item.style.oversoldGradientOpacity/100),bottomFillColor2:rgba(item.style.oversoldGradientColor,0),visible:visible&&item.style.showOversoldGradient})
  const levelSettings=[{show:item.style.showUpper,color:item.style.upperColor,style:item.style.upperLine,value:item.style.upperValue,title:String(item.style.upperValue)},{show:item.style.showMiddle,color:item.style.middleColor,style:item.style.middleLine,value:item.style.middleValue,title:String(item.style.middleValue)},{show:item.style.showLower,color:item.style.lowerColor,style:item.style.lowerLine,value:item.style.lowerValue,title:String(item.style.lowerValue)}]
  inst.levels.forEach((line,i)=>line.applyOptions({price:levelSettings[i].value,color:levelSettings[i].color,lineStyle:lineStyle(levelSettings[i].style),axisLabelVisible:visible&&item.style.showScaleLabels&&levelSettings[i].show,lineVisible:visible&&levelSettings[i].show,title:levelSettings[i].title}))
  const divergenceResult=visible&&item.inputs.divergence?divergences(data,rsi):{markers:[],bullish:[],bearish:[]}
  inst.markers.setMarkers(divergenceResult.markers as unknown as Parameters<typeof inst.markers.setMarkers>[0])
  inst.divergenceLines.forEach(line=>{try{chart.removeSeries(line)}catch{}});inst.divergenceLines=[]
  for(const segment of [...divergenceResult.bullish,...divergenceResult.bearish]){const bullish=segment[1].value>segment[0].value;const line=chart.addSeries(LineSeries,{color:bullish?'#089981':'#f23645',lineWidth:2,lineStyle:LineStyle.Solid,priceLineVisible:false,lastValueVisible:false,pointMarkersVisible:false,title:''},inst.pane);line.setData(segment);inst.divergenceLines.push(line)}
}
function remove(id:string){const chart=context.chart as IChartApi|null,inst=instances.get(id);if(!chart||!inst)return;[...inst.divergenceLines,inst.rsi,inst.ma,inst.upperBand,inst.lowerBand,inst.background,inst.bbFillUpper,inst.bbFillLower,inst.overboughtGradient,inst.oversoldGradient].forEach(s=>{try{chart.removeSeries(s)}catch{}});instances.delete(id)}
function syncAll(){const chart=context.chart as IChartApi|null;if(!chart)return;settings.forEach(item=>{if(item.enabled||instances.has(item.id))sync(item,chart)});[...instances.keys()].forEach(id=>{if(!settings.some(x=>x.id===id))remove(id)})}
function addIndicator(){const item=defaults(crypto.randomUUID());settings.push(item);editingSnapshot.value='';editingId.value=item.id;activeTab.value='inputs'}
function openSettings(id:string){const item=settings.find(x=>x.id===id);if(!item)return;editingSnapshot.value=JSON.stringify(item);editingId.value=id;activeTab.value='inputs'}
function cancelSettings(){
  const id=editingId.value
  const index=settings.findIndex(item=>item.id===id)
  const item=index>=0?settings[index]:undefined
  if(item&&editingSnapshot.value){
    try{Object.assign(item,JSON.parse(editingSnapshot.value) as Settings)}catch{}
  }else if(item){
    remove(id as string)
    settings.splice(index,1)
  }
  editingId.value=null
  editingSnapshot.value=''
}
function applySettings(){editingId.value=null;editingSnapshot.value=''}
function removeIndicator(id:string){remove(id);const i=settings.findIndex(x=>x.id===id);if(i>=0)settings.splice(i,1);if(editingId.value===id)cancelSettings()}
function resetCurrent(){if(current.value)Object.assign(current.value,defaults(current.value.id))}
watch(()=>[props.candles,props.revision,props.timeframe,context.chart,JSON.stringify(settings)],()=>{localStorage.setItem(key,JSON.stringify(settings));syncAll()},{immediate:true,flush:'post'})
watch(() => JSON.stringify(settings), () => {
  void saveChartSettings('indicators:rsi', JSON.parse(JSON.stringify(settings)) as Settings[])
    .catch(error => console.warn('[settings] RSI sync queued for retry', error))
}, { flush: 'post' })
onMounted(async () => {
  try {
    await syncChartSettings((settingKey, document) => {
      if (settingKey !== 'indicators:rsi' || !Array.isArray(document.settings)) return
      const restored = (document.settings as Settings[]).map(item => {
        const base = defaults(item.id || crypto.randomUUID())
        return { ...base, ...item, inputs: { ...base.inputs, ...item.inputs }, style: { ...base.style, ...item.style }, visibility: { ...base.visibility, ...item.visibility } }
      })
      settings.splice(0, settings.length, ...restored)
    })
    if (!getCachedChartSettings<Settings[]>('indicators:rsi')) {
      await saveChartSettings('indicators:rsi', JSON.parse(JSON.stringify(settings)) as Settings[])
    }
  } catch (error) {
    console.warn('[settings] RSI remote settings unavailable; local settings remain active', error)
  }
})
watch(()=>context.chart,chart=>{if(chart){instances.clear();syncAll()}},{flush:'post'})
onBeforeUnmount(()=>[...instances.keys()].forEach(remove))
</script>

<style scoped>
.rsi-controls{display:flex;min-width:0}.rsi-list{display:flex;align-items:center;flex-wrap:wrap;gap:5px}.rsi-chip{display:inline-flex;align-items:center;border:1px solid var(--tv-border-color);border-radius:5px;background:var(--tv-bg-secondary)}.rsi-chip button,.add-rsi{height:27px;color:var(--tv-text-secondary);font-size:11px}.rsi-name{display:flex;align-items:center;gap:5px;padding:0 7px}.rsi-name i{width:7px;height:7px;border-radius:50%}.rsi-name small{font-size:9px;color:#78869b}.rsi-name.muted{opacity:.45}.rsi-icon{padding:0 6px;border-left:1px solid var(--tv-border-color)}.rsi-icon:hover,.rsi-name:hover{color:white;background:var(--tv-selected)}.rsi-icon.danger:hover{color:#f06476}.add-rsi{padding:0 9px;border:1px solid var(--tv-border-color);border-radius:5px}.add-rsi:hover{color:var(--tv-accent);background:var(--tv-selected)}
.modal-backdrop{position:fixed;inset:0;z-index:500;display:grid;place-items:center;padding:16px;background:#05080db8}.settings-modal{width:min(460px,100%);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;color:#d1d4dc;background:#191f2b;border:1px solid #394354;border-radius:10px;box-shadow:0 18px 55px #0009;direction:ltr}.settings-modal header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #303746}.settings-modal header div{display:flex;flex-direction:column;gap:3px}.settings-modal header strong{font-size:14px}.settings-modal header small,.hint{color:#8995a8;font-size:11px}.close{font-size:22px;color:#aab4c4}.tabs{display:flex;gap:4px;padding:0 14px;border-bottom:1px solid #303746}.tabs button{padding:11px 12px;color:#929db0;font-size:12px;border-bottom:2px solid transparent}.tabs button.active{color:#fff;border-bottom-color:#2962ff}.tab-content{overflow-y:auto;padding:12px 16px}.tab-content h4{margin:8px 0;padding-bottom:6px;color:#aab6c8;font-size:10px;text-transform:uppercase;border-bottom:1px solid #303746}.row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:34px;color:#c3cada;font-size:11px}.row.disabled{opacity:.4}.row input[type=number],.row select,.style-row select{width:145px;min-height:27px;padding:3px 7px;color:#e2e8f0;background:#10141c;border:1px solid #394354;border-radius:4px;font-size:11px}.row input[type=checkbox],.style-row input[type=checkbox],.visibility input{accent-color:#2962ff}.hint{line-height:1.6}.style-row{display:grid;grid-template-columns:minmax(0,1fr) 36px 76px 76px minmax(55px,1fr);align-items:center;gap:7px;min-height:38px;color:#c3cada;font-size:11px}.style-row label{display:flex;align-items:center;gap:6px}.style-row input[type=color]{width:36px;height:25px;padding:2px;background:#10141c;border:1px solid #394354;border-radius:4px}.style-row input[type=range]{width:100%}.style-row select{width:100px}.visibility{display:grid;grid-template-columns:1fr 1fr;gap:13px 10px;padding:8px 0;color:#c3cada;font-size:12px}.visibility label{display:flex;align-items:center;gap:7px}.settings-modal footer{display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid #303746}.settings-modal footer span{flex:1}.settings-modal footer button{padding:7px 13px;border-radius:5px;font-size:11px}.reset,.cancel{color:#c3cada;border:1px solid #465267}.done{color:white;background:#2962ff}@media(max-width:520px){.settings-modal{max-height:92vh}.style-row{grid-template-columns:minmax(0,1fr) 34px 66px 66px minmax(42px,1fr);gap:5px}.style-row select{width:66px}}
</style>
