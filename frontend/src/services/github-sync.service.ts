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
let requestSequence = 0

type ParsedBody =
  | { kind: 'json'; data: Record<string, unknown> }
  | { kind: 'text'; forbidden: boolean }
  | { kind: 'html' | 'empty' | 'invalid_json' }

class GitHubSyncError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number | null,
    readonly upstreamStatus: number | null = null,
  ) {
    const githubStatus = upstreamStatus !== null && upstreamStatus !== status ? ' / GitHub ' + upstreamStatus : ''
    super(status === null ? message : message + ' (HTTP ' + status + githubStatus + ')')
    this.name = 'GitHubSyncError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseBody(raw: string, contentType: string): ParsedBody {
  const text = raw.trim()
  if (!text) return { kind: 'empty' }
  if (text.startsWith('<') || /^text\/html\b/i.test(contentType)) return { kind: 'html' }
  if (/[/+]json\b/i.test(contentType) || text.startsWith('{') || text.startsWith('[')) {
    try {
      const data = JSON.parse(text)
      if (isRecord(data)) return { kind: 'json', data }
    } catch {
      // Keep the HTTP status available even if the body cannot be decoded.
    }
    return { kind: 'invalid_json' }
  }
  return { kind: 'text', forbidden: text === 'Forbidden' }
}

function invalidResponse(kind: ParsedBody['kind'], status: number) {
  const messages = {
    empty: 'پاسخ سرور خالی است.',
    html: 'سرور به‌جای پاسخ همگام‌سازی، یک صفحهٔ HTML فرستاد.',
    invalid_json: 'پاسخ JSON سرور معتبر نیست.',
    text: 'سرور به‌جای پاسخ JSON، متن ساده فرستاد.',
    json: 'ساختار پاسخ همگام‌سازی معتبر نیست.',
  }
  return new GitHubSyncError('invalid_response', messages[kind], status)
}

function responseError(status: number, body: ParsedBody): GitHubSyncError {
  if (status === 403 && body.kind === 'text' && body.forbidden) {
    return new GitHubSyncError('android_session', 'نشست برنامه در Android معتبر نیست. برنامه را دوباره باز کنید.', status)
  }
  if (body.kind !== 'json' && body.kind !== 'text') return invalidResponse(body.kind, status)

  // Extract only known markers. Raw response text can contain sensitive data.
  const reason = body.kind === 'json' ? body.data.message ?? body.data.detail : undefined
  const detail = typeof reason === 'string' ? reason : ''
  const upstream = /^GitHub HTTP ([1-5]\d{2})\b/.exec(detail)
  const upstreamStatus = upstream ? Number(upstream[1]) : null
  const failure = (code: string, message: string) => new GitHubSyncError(code, message, status, upstreamStatus)
  if (/^GitHub connection failed \(\w*Timeout(?:Exception)?\)/.test(detail)) {
    return failure('github_timeout', 'مهلت دریافت پاسخ از GitHub به پایان رسید.')
  }
  if (detail.startsWith('GitHub connection failed (')) {
    return failure('github_network', 'ارتباط سرور برنامه با GitHub برقرار نشد.')
  }
  if (detail === 'Sync requests must come from the local app.') {
    return failure('invalid_origin', 'سرور برنامه مبدأ درخواست همگام‌سازی را نپذیرفت.')
  }
  if (detail === 'Choose a private GitHub repository.') {
    return failure('github_forbidden', 'برای همگام‌سازی یک مخزن خصوصی GitHub انتخاب کنید.')
  }
  if (detail.startsWith('Initialize the GitHub branch with a commit')) {
    return failure('branch_uninitialized', 'برای اولین ارسال فایل بزرگ، شاخهٔ GitHub باید دست‌کم یک commit داشته باشد.')
  }

  switch (upstreamStatus ?? status) {
    case 400: return failure('invalid_settings', 'تنظیمات GitHub یا اطلاعات درخواست کامل و معتبر نیست.')
    case 401: return failure('unauthorized', 'احراز هویت GitHub ناموفق بود. اعتبار توکن را بررسی کنید.')
    case 403: return failure('forbidden', 'دسترسی رد شد. مجوز نوشتن توکن و دسترسی به مخزن و شاخهٔ GitHub را بررسی کنید.')
    case 404: return upstreamStatus === 404
      ? failure('github_not_found', 'مخزن یا شاخه در GitHub پیدا نشد یا توکن اجازهٔ دیدن آن را ندارد.')
      : failure('not_found', 'مسیر درخواست یا منبع موردنظر در سرور برنامه پیدا نشد.')
    case 409: return failure('conflict', 'در داده‌ها یا تاریخچهٔ GitHub تعارض وجود دارد. نسخه‌ها باید بررسی شوند.')
    case 413: return failure('too_large', 'حجم فایل از حد مجاز همگام‌سازی بیشتر است.')
    case 422: return failure('unprocessable', 'تنظیمات، درخواست یا فایل همگام‌سازی معتبر نیست.')
    case 503: return upstreamStatus === 503
      ? failure('server_error', 'سرویس GitHub موقتاً در دسترس نیست.')
      : failure('storage_unavailable', 'دسترسی به ذخیره‌سازی محلی همگام‌سازی ممکن نشد.')
    default: return failure('server_error', upstreamStatus !== null
      ? 'GitHub نتوانست درخواست همگام‌سازی را انجام دهد.'
      : 'سرور برنامه نتوانست درخواست همگام‌سازی را انجام دهد.')
  }
}

async function request<T>(path: string, method = 'GET', body?: object, keepalive = false): Promise<T> {
  const startedAt = Date.now()
  const requestId = 'tm-' + startedAt.toString(36) + '-' + (++requestSequence).toString(36)
  const log = (stage: string, fields: Record<string, string | number | null> = {}) => {
    console.info('[github-sync]', JSON.stringify({
      requestId, operation: path, stage, elapsedMs: Date.now() - startedAt, ...fields,
    }))
  }
  log('request')

  let timer: ReturnType<typeof setTimeout> | undefined
  let timedOut = false
  let status: number | null = null
  try {
    if (!keepalive && typeof AbortController !== 'function') {
      throw new GitHubSyncError('unsupported_webview', 'WebView برای کنترل مهلت درخواست نیاز به به‌روزرسانی دارد.', null)
    }
    const controller = keepalive ? undefined : new AbortController()
    if (controller) {
      timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, method === 'GET' ? 5000 : 45000)
    }
    const headers: Record<string, string> = { 'X-Trade-Sync-Request-Id': requestId }
    if (body) headers['Content-Type'] = 'application/json'
    const response = await fetch('/api/github/' + path, {
      method,
      cache: 'no-store',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller?.signal,
      keepalive,
    })
    status = response.status
    log('headers', { status })
    const parsed = parseBody(await response.text(), response.headers.get('content-type') ?? '')
    log('body', { status, kind: parsed.kind })
    if (!response.ok || (parsed.kind === 'json' && parsed.data.ok === false)) {
      throw responseError(status, parsed)
    }
    if (parsed.kind !== 'json') throw invalidResponse(parsed.kind, status)
    const valid = path === 'status'
      ? typeof parsed.data.enabled === 'boolean' && isRecord(parsed.data.settings) && isRecord(parsed.data.queue)
        && Array.isArray(parsed.data.backups)
      : parsed.data.ok === true && typeof parsed.data.message === 'string' && typeof parsed.data.changed === 'boolean'
    if (!valid) throw invalidResponse(parsed.kind, status)
    log('complete', { status })
    return parsed.data as T
  } catch (error) {
    let failure: GitHubSyncError
    if (error instanceof GitHubSyncError) {
      failure = error
    } else if (timedOut) {
      failure = new GitHubSyncError('timeout', 'مهلت دریافت پاسخ از سرور برنامه به پایان رسید.', status)
    } else if (status !== null) {
      failure = new GitHubSyncError('response_read_failed', 'خواندن پاسخ سرور برنامه کامل نشد.', status)
    } else {
      failure = new GitHubSyncError('network', 'ارتباط با سرور برنامه برقرار نشد.', status)
    }
    log('failed', { status: failure.status, code: failure.code, upstreamStatus: failure.upstreamStatus })
    throw failure
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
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
  void request<SyncResult>('push', 'POST', { automatic: true }, true).catch(() => {})
}
