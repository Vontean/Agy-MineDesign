/**
 * 伴生应用回环反向代理（供 Antigravity MCP App 外壳嵌入）。
 *
 * 为什么需要它：
 * - Antigravity 原生 MCP App 的 `about:srcdoc` 沙箱会拦截嵌套 `srcdoc` 画板并限制 4 并发；
 * - 但 MCP App 的 `_meta.ui.csp.frameDomains` 官方允许嵌入 `http://127.0.0.1:<port>` 的子 iframe；
 * - 本模块在随机本地端口反代 MineDesign 伴生应用，并在 `/app/<token>/` 外壳中注入轻量桥：
 *   1. 画板与资源全部走伴生应用原生 HTTP + SSE（零 CSP 拦截、零并发上限）；
 *   2. `app.sendMessage()` 通过 `postMessage` 转发给外层 Antigravity MCP App，由外层走官方 `ui/message` 直通当前对话；
 *   3. 接收外层转发的 `hostContext`（主题/语言）与 `open-doc`（模型切作品）。
 *
 * @module agy-minedesign/src/companion-proxy
 */

import http from 'node:http'
import net from 'node:net'
import { createCompanion } from './companion.js'

/** 注入到 `/app/<token>/` 中的跨帧通信桥（仅作用于内存响应体，不改动本机上游文件）。 */
const BRIDGE_INJECTION = `client = createServiceClient({ app: null, apiBase: config2.api });
  let __agyHostContext = {};
  const __agyRpc = (type, payload) => new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => {
      window.removeEventListener("message", onMsg);
      resolve({ isError: true });
    }, 15000);
    const onMsg = (e) => {
      if (e.data && e.data.type === type + "-result" && e.data.id === id) {
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        resolve(e.data.result || { isError: false });
      }
    };
    window.addEventListener("message", onMsg);
    window.parent.postMessage({ type, id, payload }, "*");
  });
  app = {
    getHostContext() { return __agyHostContext; },
    sendMessage(payload) { return __agyRpc("agy:send-message", payload); },
    openLink(payload) { return __agyRpc("agy:open-link", payload); },
    close() { return Promise.resolve(); }
  };
  window.addEventListener("message", (e) => {
    if (!e.data || typeof e.data !== "object") return;
    if (e.data.type === "agy:host-context" && e.data.context) {
      __agyHostContext = e.data.context;
      applyContext(e.data.context);
      applyLocale();
    } else if (e.data.type === "agy:open-doc" && e.data.doc) {
      const next = e.data.doc;
      docs = docs.filter((d2) => d2.id !== next.id).concat(next);
      renderProjects();
      if (bridge) select(next.id).catch(fail);
    }
  });
  window.parent.postMessage({ type: "agy:inner-ready" }, "*");`

/**
 * 修补伴生应用 `/app/<token>/` HTML：保持原生 HTTP 模式，并接通父窗口 MCP App 的 `sendMessage`。
 * @param {string} html - 上游响应 HTML。
 * @returns {string} 修补后的 HTML。
 */
export function patchCompanionHtml(html) {
  return html
    .replace(/if\s*\(\s*window\.parent\s*!==\s*window\s*\)/g, 'if (false)')
    .replace(/\}\s*else\s*\$\(\s*["']send["']\s*\)\.disabled\s*=\s*true\s*;/g, '} else {}')
    .replace(/client\s*=\s*createServiceClient\(\{\s*app,\s*apiBase:\s*config2\.api\s*\}\);/g, BRIDGE_INJECTION)
}

/**
 * 创建伴生应用及其回环反向代理控制器。
 *
 * @param {object} options
 * @param {{ command: string, args: string[], env?: Record<string, string> }} options.launch
 * @param {string} options.cli
 * @param {string} options.workspace
 */
export function createCompanionProxy({ launch, cli, workspace }) {
  const companion = createCompanion({ launch, cli, workspace })
  /** @type {http.Server | null} */
  let server = null
  /** @type {number | null} */
  let proxyPort = null
  /** @type {Promise<number> | null} */
  let listening = null

  async function resolveTarget() {
    const appUrl = await companion.ensureUrl()
    if (!appUrl) return null
    const parsed = new URL(appUrl)
    return {
      appUrl,
      hostname: parsed.hostname,
      port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)),
      pathname: parsed.pathname,
    }
  }

  function ensureServer() {
    if (proxyPort !== null) return Promise.resolve(proxyPort)
    if (listening !== null) return listening

    listening = new Promise((resolve, reject) => {
      const srv = http.createServer(async (req, res) => {
        const target = await resolveTarget()
        if (!target) {
          res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('MineDesign companion is starting...')
          return
        }

        const reqUrl = req.url || '/'
        const isRoot = reqUrl === '/' || reqUrl === '/index.html' || reqUrl.startsWith('/?')
        const upstreamPath = isRoot ? target.pathname : reqUrl
        const isAppPath = isRoot || upstreamPath.startsWith('/app/')

        const headers = { ...req.headers, host: `${target.hostname}:${target.port}` }
        if (isAppPath) headers['accept-encoding'] = 'identity'
        if (headers.origin) headers.origin = `http://${target.hostname}:${target.port}`
        if (headers.referer) {
          try {
            const ref = new URL(headers.referer)
            headers.referer = `http://${target.hostname}:${target.port}${ref.pathname}${ref.search}`
          } catch {
            delete headers.referer
          }
        }

        const upstream = http.request(
          {
            hostname: target.hostname,
            port: target.port,
            path: upstreamPath,
            method: req.method,
            headers,
          },
          (upRes) => {
            const resHeaders = { ...upRes.headers }
            delete resHeaders['x-frame-options']
            const ctype = String(resHeaders['content-type'] || '')
            const shouldPatch = isAppPath && /(?:text\/html|javascript)/i.test(ctype)
            if (!shouldPatch) {
              res.writeHead(upRes.statusCode || 502, resHeaders)
              upRes.pipe(res)
              return
            }

            /** @type {Buffer[]} */
            const chunks = []
            upRes.on('data', (chunk) => chunks.push(chunk))
            upRes.on('end', () => {
              const body = patchCompanionHtml(Buffer.concat(chunks).toString('utf8'))
              const out = Buffer.from(body, 'utf8')
              delete resHeaders['content-encoding']
              delete resHeaders['transfer-encoding']
              resHeaders['content-length'] = String(out.length)
              res.writeHead(upRes.statusCode || 200, resHeaders)
              res.end(out)
            })
          },
        )

        upstream.on('error', (error) => {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
            res.end(`MineDesign proxy error: ${error.message}`)
          } else {
            res.end()
          }
        })

        req.on('aborted', () => upstream.destroy())
        req.pipe(upstream)
      })

      srv.on('upgrade', async (req, socket, head) => {
        const target = await resolveTarget()
        if (!target) {
          socket.destroy()
          return
        }
        const upstream = net.connect(target.port, target.hostname, () => {
          const reqLines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`]
          for (let i = 0; i < req.rawHeaders.length; i += 2) {
            const key = req.rawHeaders[i]
            const val = key.toLowerCase() === 'host' ? `${target.hostname}:${target.port}` : req.rawHeaders[i + 1]
            reqLines.push(`${key}: ${val}`)
          }
          upstream.write(`${reqLines.join('\r\n')}\r\n\r\n`)
          if (head && head.length > 0) upstream.write(head)
          upstream.pipe(socket)
          socket.pipe(upstream)
        })
        upstream.on('error', () => socket.destroy())
        socket.on('error', () => upstream.destroy())
      })

      srv.on('error', (error) => {
        listening = null
        reject(error)
      })

      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address()
        proxyPort = typeof addr === 'object' && addr ? addr.port : null
        server = srv
        listening = null
        if (proxyPort === null) reject(new Error('failed to bind local proxy port'))
        else resolve(proxyPort)
      })
    })

    return listening
  }

  return {
    async ensureProxy() {
      const [target, port] = await Promise.all([resolveTarget(), ensureServer()])
      if (!target || !port) return null
      const origin = `http://127.0.0.1:${port}`
      return {
        origin,
        appUrl: `${origin}${target.pathname}`,
      }
    },

    async open(path, kind = 'design') {
      return companion.open(path, kind)
    },

    dispose() {
      companion.dispose()
      try {
        server?.close()
      } catch {
        /* 已关闭 */
      }
      server = null
      proxyPort = null
    },
  }
}
