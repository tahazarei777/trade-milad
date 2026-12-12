export interface GitHubSettings {
  github_owner: string
  github_repo: string
  github_branch: string
  github_db_path: string
  sync_enabled: boolean
}

export interface GitHubStatus {
  enabled: boolean
  last_pull: string | null
  last_push: string | null
  error: string | null
  settings: GitHubSettings
  token_configured: boolean
  backups: string[]
  queue: {
    status: 'idle' | 'pending' | 'in_progress' | 'completed' | 'conflict'
    revision: number
    attempts: number
    retry_at: string | null
  }
}

interface SyncResult {
  ok: boolean
  message: string
  changed: boolean
}

type EditableSettings = GitHubSettings & { github_token: string }
let enabled = false

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api/github/' + path, {
    method,
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(method === 'GET' ? 5000 : 45000),
  })
  const result = await response.json()
  if (!response.ok || result.ok === false) {
    throw new Error(result.message || 'درخواست همگام‌سازی ناموفق بود.')
  }
  return result
}

export async function githubStatus() {
  const status = await request<GitHubStatus>('status')
  enabled = status.enabled
  return status
}

export function testGitHub(settings: EditableSettings) {
  return request<SyncResult>('test', 'POST', settings)
}

export async function saveGitHubSettings(settings: EditableSettings) {
  const result = await request<SyncResult>('settings', 'PUT', settings)
  enabled = settings.sync_enabled
  return result
}

export function pullGitHub(options: { automatic?: boolean; overwrite_local?: boolean } = {}) {
  return request<SyncResult>('pull', 'POST', options)
}

export function pushGitHub() {
  return request<SyncResult>('push', 'POST', {})
}

export function restoreGitHubBackup(backup: string) {
  return request<SyncResult>('restore', 'POST', { backup })
}

export async function pullGitHubOnStartup() {
  if ((await githubStatus()).enabled) {
    return pullGitHub({ automatic: true })
  }
}

export function pushGitHubOnExit() {
  if (!enabled) return
  void fetch('/api/github/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ automatic: true }),
    keepalive: true,
  }).catch(() => {})
}
