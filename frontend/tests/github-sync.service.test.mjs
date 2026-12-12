import assert from 'node:assert/strict'
import { test } from 'node:test'
import { githubStatus, pushGitHubOnExit, saveGitHubSettings, testGitHub } from '../src/services/github-sync.service.ts'

const settings = {
  github_owner: 'fixture-owner',
  github_repo: 'fixture-repo',
  github_branch: 'main',
  github_db_path: 'trade.sqlite3',
  github_token: 'fixture-token-not-for-logs',
  sync_enabled: false,
}
const success = { ok: true, message: 'Connected.', changed: false }

function captureLogs(t) {
  const log = []
  t.mock.method(console, 'info', (label, fields) => {
    assert.equal(label, '[github-sync]')
    log.push(JSON.parse(fields))
  })
  return log
}

async function expectError(request, code, status, message, upstreamStatus = null) {
  await assert.rejects(request, (error) => {
    assert.equal(error.name, 'GitHubSyncError')
    assert.equal(error.code, code)
    assert.equal(error.status, status)
    assert.equal(error.upstreamStatus, upstreamStatus)
    assert.match(error.message, message)
    if (status !== null) assert.ok(error.message.includes('HTTP ' + status))
    return true
  })
}

test('successful JSON returns the result and traces the phases without logging the settings', async (t) => {
  const log = captureLogs(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(success))
  assert.deepEqual(await testGitHub(settings), success)
  const [path, options] = fetch.mock.calls[0].arguments
  assert.equal(path, '/api/github/test')
  assert.equal(options.method, 'POST')
  assert.deepEqual(JSON.parse(options.body), settings)
  assert.equal(options.headers['X-Trade-Sync-Request-Id'], log[0].requestId)
  assert.deepEqual(log.map(event => event.stage), ['request', 'headers', 'body', 'complete'])
  assert.ok(log.every(event => event.requestId === log[0].requestId))
  assert.doesNotMatch(JSON.stringify(log), /fixture-token|fixture-owner|fixture-repo/)
})

test('the status request accepts valid status JSON with the queue data', async (t) => {
  captureLogs(t)
  const { github_token: _, ...publicSettings } = settings
  const status = {
    enabled: false, last_pull: null, last_push: null, error: null, settings: publicSettings,
    token_configured: true, backups: [], queue: { status: 'idle', revision: 0, attempts: 0, retry_at: null },
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json(status))
  assert.deepEqual(await githubStatus(), status)
})

for (const [status, code, message] of [
  [401, 'unauthorized', /احراز هویت/],
  [403, 'forbidden', /دسترسی رد شد/],
  [409, 'conflict', /تعارض/],
  [422, 'unprocessable', /معتبر نیست/],
  [500, 'server_error', /سرور برنامه/],
]) {
  test('JSON HTTP ' + status + ' keeps its status and shows a Persian message', async (t) => {
    const log = captureLogs(t)
    t.mock.method(globalThis, 'fetch', async () => Response.json({ detail: 'private upstream detail' }, { status }))
    await expectError(testGitHub(settings), code, status, message)
    assert.equal(log.at(-1).stage, 'failed')
    assert.equal(log.at(-1).status, status)
    assert.doesNotMatch(JSON.stringify(log), /private upstream detail/)
  })
}

test('the plain Forbidden response is reported as the Android session error', async (t) => {
  captureLogs(t)
  t.mock.method(globalThis, 'fetch', async () => new Response('Forbidden', { status: 403 }))
  await expectError(testGitHub(settings), 'android_session', 403, /نشست برنامه در Android/)
})

test('a JSON rejection by the local Origin check is distinct from a GitHub 403', async (t) => {
  captureLogs(t)
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    ok: false, message: 'Sync requests must come from the local app.',
  }, { status: 403 }))
  await expectError(testGitHub(settings), 'invalid_origin', 403, /مبدأ درخواست/)
})

for (const [status, kind, body, contentType, message] of [
  [502, 'html', '<html>unexpected server page</html>', 'text/html', /HTML/],
  [200, 'html', '<!doctype html><html>login</html>', 'text/plain', /HTML/],
  [500, 'empty', '', 'text/plain', /خالی/],
  [204, 'empty', null, '', /خالی/],
  [422, 'invalid_json', '{"message":', 'application/json', /JSON.+معتبر نیست/],
  [200, 'invalid_json', 'bad JSON', 'application/problem+json', /JSON.+معتبر نیست/],
  [200, 'text', 'unexpected text', 'text/plain', /متن ساده/],
  [200, 'json', '{}', 'application/json', /ساختار پاسخ/],
]) {
  test(kind + ' body with HTTP ' + status + ' keeps the status', async (t) => {
    const log = captureLogs(t)
    t.mock.method(globalThis, 'fetch', async () => new Response(body, {
      status, headers: { 'Content-Type': contentType },
    }))
    await expectError(testGitHub(settings), 'invalid_response', status, message)
    assert.equal(log.find(event => event.stage === 'body').kind, kind)
    assert.doesNotMatch(JSON.stringify(log), /unexpected|bad JSON|<html>/)
  })
}

for (const [upstreamStatus, code, message] of [
  [401, 'unauthorized', /احراز هویت/],
  [403, 'forbidden', /دسترسی رد شد/],
  [404, 'github_not_found', /مخزن یا شاخه/],
  [422, 'unprocessable', /معتبر نیست/],
]) {
  test('GitHub HTTP ' + upstreamStatus + ' stays distinct from local HTTP 502', async (t) => {
    captureLogs(t)
    t.mock.method(globalThis, 'fetch', async () => Response.json({
      ok: false, message: 'GitHub HTTP ' + upstreamStatus + ': fixture-private-detail',
    }, { status: 502 }))
    await expectError(testGitHub(settings), code, 502, message, upstreamStatus)
  })
}

test('a GitHub timeout is distinct from a timeout waiting for the local server', async (t) => {
  captureLogs(t)
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    ok: false, message: 'GitHub connection failed (ReadTimeout): fixture-private-detail',
  }, { status: 502 }))
  await expectError(testGitHub(settings), 'github_timeout', 502, /مهلت دریافت پاسخ از GitHub/)
})

test('a timeout waiting for headers aborts the local request', async (t) => {
  captureLogs(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal
  t.mock.method(globalThis, 'fetch', async (_path, options) => {
    signal = options.signal
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })
  })
  const result = expectError(testGitHub(settings), 'timeout', null, /مهلت دریافت پاسخ از سرور برنامه/)
  t.mock.timers.tick(44999)
  assert.equal(signal.aborted, false)
  t.mock.timers.tick(1)
  await result
  assert.equal(signal.aborted, true)
})

test('a timeout while reading the body preserves the HTTP status already received', async (t) => {
  const log = captureLogs(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', async (_path, { signal }) => {
    const response = Response.json({}, { status: 500 })
    t.mock.method(response, 'text', async () => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))
    return response
  })
  const result = expectError(testGitHub(settings), 'timeout', 500, /مهلت دریافت پاسخ/)
  while (!log.some(event => event.stage === 'headers')) await Promise.resolve()
  t.mock.timers.tick(45000)
  await result
})

test('a failed network request shows a connection error without dumping the exception', async (t) => {
  const log = captureLogs(t)
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('private exception text') })
  await expectError(testGitHub(settings), 'network', null, /ارتباط با سرور برنامه برقرار نشد/)
  assert.doesNotMatch(JSON.stringify(log), /private exception text/)
})

test('WebView without AbortSignal.timeout can still send a request', async (t) => {
  captureLogs(t)
  const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')
  Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined })
  t.after(() => {
    if (descriptor) Object.defineProperty(AbortSignal, 'timeout', descriptor)
    else delete AbortSignal.timeout
  })
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(success))
  assert.deepEqual(await testGitHub(settings), success)
  assert.ok(fetch.mock.calls[0].arguments[1].signal instanceof AbortSignal)
})

test('automatic page-exit push keeps the request alive without a client timeout', async (t) => {
  const log = captureLogs(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(success))
  await saveGitHubSettings({ ...settings, sync_enabled: true })
  pushGitHubOnExit()
  const [path, options] = fetch.mock.calls[1].arguments
  assert.equal(path, '/api/github/push')
  assert.deepEqual(JSON.parse(options.body), { automatic: true })
  assert.equal(options.keepalive, true)
  assert.equal(options.signal, undefined)
  await saveGitHubSettings(settings)
  assert.equal(log[0].operation, 'settings')
})
