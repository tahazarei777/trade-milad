import { shallowRef } from 'vue'
import axios, { type AxiosInstance } from 'axios'
import type { IChartApi, ISeriesApi } from 'lightweight-charts'
import type { Candle } from '../types'

export type PluginActivationMode = 'exclusive' | 'persistent'
export type PluginKind = 'tool' | 'indicator' | 'market' | 'panel'

export interface PluginManifest {
  id: string
  title: string
  description?: string
  icon?: string
  version?: string
  kind?: PluginKind
  activation_mode?: PluginActivationMode
  placement?: 'left-toolbar' | 'topbar' | 'panel' | 'none'
  frontend_url?: string | null
  [key: string]: unknown
}

export interface PluginMarketContext {
  exchange: string
  symbol: string
  timeframe: string
  lastPrice: number | null
}

export interface PluginContext {
  chart: IChartApi
  series: ISeriesApi<any>
  container: HTMLElement
  market: PluginMarketContext
  http: AxiosInstance
  logger: Pick<Console, 'debug' | 'info' | 'warn' | 'error'>
  onMarketUpdate(callback: (candle: Candle, previous: Candle | null) => void): () => void
  onDispose(callback: () => void): () => void
  notify(title: string, message: string, level?: 'info' | 'success' | 'warning' | 'error'): void
}

export interface PluginModule {
  activate(context: PluginContext): void | Promise<void>
  deactivate?(context: PluginContext): void | Promise<void>
}

export interface LoadedTool {
  manifest: PluginManifest
  module: PluginModule
}

export const tools = shallowRef<LoadedTool[]>([])
let loadingPromise: Promise<void> | null = null

function isValidManifest(value: unknown): value is PluginManifest {
  if (!value || typeof value !== 'object') return false
  const manifest = value as Record<string, unknown>
  return (
    typeof manifest.id === 'string' &&
    /^[a-z0-9][a-z0-9_-]{0,63}$/.test(manifest.id) &&
    typeof manifest.title === 'string' &&
    manifest.title.trim().length > 0 &&
    typeof manifest.frontend_url === 'string' &&
    manifest.frontend_url.startsWith('/plugins/')
  )
}

export async function loadPlugins(force = false): Promise<void> {
  if (loadingPromise) return loadingPromise
  if (!force && tools.value.length > 0) return

  loadingPromise = (async () => {
    const response = await axios.get<{ plugins: unknown[] }>('/api/plugins', {
      timeout: 15000,
      headers: { 'Cache-Control': 'no-cache' },
    })
    const manifests = Array.isArray(response.data?.plugins) ? response.data.plugins : []

    const loaded = await Promise.all(
      manifests.map(async (rawManifest): Promise<LoadedTool | null> => {
        if (!isValidManifest(rawManifest)) return null
        const manifest = rawManifest
        try {
          // Version the ESM URL: changing manifest.version forces a fresh plugin module.
          const pluginUrl = new URL(manifest.frontend_url as string, window.location.origin)
          pluginUrl.searchParams.set('v', manifest.version || '0.1.0')
          const imported = await import(/* @vite-ignore */ pluginUrl.toString())
          const pluginModule = imported.default as PluginModule | undefined
          if (!pluginModule || typeof pluginModule.activate !== 'function') {
            console.warn(`[plugins] ${manifest.id} has no activate(context) export`)
            return null
          }
          return { manifest, module: pluginModule }
        } catch (error) {
          console.error(`[plugins] failed to load ${manifest.id}`, error)
          return null
        }
      }),
    )
    tools.value = loaded.filter((plugin): plugin is LoadedTool => plugin !== null)
  })()

  try {
    await loadingPromise
  } finally {
    loadingPromise = null
  }
}
