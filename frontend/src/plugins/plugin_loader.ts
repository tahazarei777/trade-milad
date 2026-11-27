import { ref } from 'vue'
import axios from 'axios'

export interface ToolManifest { id: string; title: string; icon?: string; version?: string; frontend_url: string }
export interface LoadedTool { manifest: ToolManifest; module: any }

export const tools = ref<LoadedTool[]>([])

export async function loadPlugins(): Promise<void> {
  const { data } = await axios.get('/api/plugins')
  for (const p of data.plugins as ToolManifest[]) {
    try {
      const mod = await import(/* @vite-ignore */ p.frontend_url)
      const m = mod.default
      if (m && typeof m.activate === 'function') tools.value.push({ manifest: p, module: m })
    } catch (e) { console.error('plugin load failed:', p.id, e) }
  }
}