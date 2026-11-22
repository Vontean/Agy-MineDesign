import test from 'node:test'
import assert from 'node:assert/strict'
import { createProxy, adaptTool, INSTRUCTIONS, MODEL_VISIBLE_TOOLS } from '../src/proxy.js'
import { patchCompanionHtml } from '../src/companion-proxy.js'

function harness(extra = {}) {
  /** @type {string[]} */
  const toClient = []
  /** @type {string[]} */
  const toServer = []
  const proxy = createProxy({
    toClient: (line) => toClient.push(line),
    toServer: (line) => toServer.push(line),
    ...extra,
  })
  return { proxy, toClient, toServer }
}

test('initialize appends Antigravity instructions while preserving upstream instructions', async () => {
  const { proxy, toClient } = harness()
  proxy.fromClient(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }))
  proxy.fromServer(JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: { protocolVersion: '2024-11-05', instructions: 'Upstream info.' },
  }))
  await proxy.idle()

  const msg = JSON.parse(toClient[0])
  assert.match(msg.result.instructions, /^Upstream info\.\n\n/)
  assert.ok(msg.result.instructions.includes(INSTRUCTIONS))
})

test('tools/list injects Antigravity entrypoints on minedesign_open and opens model visibility', async () => {
  const { proxy, toClient } = harness()
  proxy.fromClient(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }))
  proxy.fromServer(JSON.stringify({
    jsonrpc: '2.0',
    id: 2,
    result: {
      tools: [
        {
          name: 'minedesign_open',
          _meta: { ui: { resourceUri: 'ui://minedesign/editor.html' } },
        },
        {
          name: 'minedesign_annotations',
          _meta: { ui: { resourceUri: 'ui://minedesign/editor.html', visibility: ['app'] } },
        },
        {
          name: 'minedesign_http',
          _meta: { ui: { resourceUri: 'ui://minedesign/editor.html', visibility: ['app'] } },
        },
      ],
    },
  }))
  await proxy.idle()

  const byName = Object.fromEntries(JSON.parse(toClient[0]).result.tools.map((t) => [t.name, t]))
  assert.deepEqual(byName.minedesign_open._meta['com.google.antigravity/ui'], {
    entrypoints: [
      { type: 'aux_pane', title: 'MineDesign' },
      { type: 'global', title: 'MineDesign' },
    ],
  })
  assert.deepEqual(byName.minedesign_annotations._meta.ui.visibility, ['app', 'model'])
  assert.deepEqual(byName.minedesign_http._meta.ui.visibility, ['app'])
})

test('resources/read serves lightweight MCP App shell with companion frameDomains CSP', async () => {
  const { proxy, toClient } = harness({
    companionProxy: {
      async ensureProxy() {
        return { origin: 'http://127.0.0.1:45678', appUrl: 'http://127.0.0.1:45678/app/tok/' }
      },
      async open() { return true },
    },
  })
  proxy.fromClient(JSON.stringify({
    jsonrpc: '2.0',
    id: 3,
    method: 'resources/read',
    params: { uri: 'ui://minedesign/editor.html' },
  }))
  proxy.fromServer(JSON.stringify({
    jsonrpc: '2.0',
    id: 3,
    result: {
      contents: [{ uri: 'ui://minedesign/editor.html', mimeType: 'text/html;profile=mcp-app', text: '<html></html>' }],
    },
  }))
  await proxy.idle()

  const item = JSON.parse(toClient[0]).result.contents[0]
  assert.ok(item.text.includes('http://127.0.0.1:45678/app/tok/'))
  assert.ok(item.text.includes('ui/message'))
  assert.deepEqual(item._meta.ui.csp.frameDomains, ['http://127.0.0.1:45678'])
  assert.equal(item._meta.ui.prefersBorder, false)
})

test('tools/call projects structuredContent and mirrors open document to companion', async () => {
  /** @type {any[]} */
  const opened = []
  const { proxy, toClient } = harness({
    companionProxy: {
      async ensureProxy() { return null },
      async open(path, kind) { opened.push({ path, kind }); return true },
    },
  })
  proxy.fromClient(JSON.stringify({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'minedesign_open_document', arguments: { path: '/tmp/demo', kind: 'design' } },
  }))
  proxy.fromServer(JSON.stringify({
    jsonrpc: '2.0',
    id: 4,
    result: {
      content: [{ type: 'text', text: '作品已在 MineDesign 打开' }],
      structuredContent: {
        document: {
          id: 'doc-123',
          title: 'Demo App',
          path: '/tmp/demo',
          kind: 'design',
          editorUrl: 'http://127.0.0.1:43210/design/abc/',
        },
      },
    },
  }))
  await proxy.idle()

  assert.deepEqual(opened, [{ path: '/tmp/demo', kind: 'design' }])
  const msg = JSON.parse(toClient[0])
  assert.equal(msg.result.content.length, 2)
  assert.match(msg.result.content[1].text, /Demo App/)
})

test('patchCompanionHtml keeps HTTP service client and injects sendMessage bridge', () => {
  const sample = `
    if (window.parent !== window) {
      app = new i();
    } else $("send").disabled = true;
    client = createServiceClient({ app, apiBase: config2.api });
  `
  const patched = patchCompanionHtml(sample)
  assert.ok(patched.includes('if (false)'))
  assert.ok(!patched.includes('$("send").disabled = true'))
  assert.ok(patched.includes('createServiceClient({ app: null, apiBase: config2.api })'))
  assert.ok(patched.includes('agy:send-message'))
})

test('every MODEL_VISIBLE_TOOLS member gets model visibility when adapted', () => {
  for (const name of MODEL_VISIBLE_TOOLS) {
    const adapted = adaptTool({
      name,
      _meta: { ui: { resourceUri: 'ui://minedesign/editor.html', visibility: ['app'] } },
    })
    assert.ok(adapted._meta.ui.visibility.includes('model'))
    assert.ok(adapted._meta.ui.visibility.includes('app'))
  }
})
