/**
 * Antigravity MCP 行协议代理：Antigravity ⇄ MineDesign (`mdn mcp`)。
 *
 * 采用「原生 MCP App 外壳 + 伴生回环反代 iframe」融合架构：
 *   1. `initialize` 应答：追加简短的 Antigravity 路由与打开说明；
 *   2. `tools/list` 应答：
 *      - 给 `minedesign_open` 注入 `com.google.antigravity/ui`（右侧栏 `aux_pane` + 左侧全屏 `global`）；
 *      - 把模型需要调用的读事件/标注类工具从 `["app"]` 放开为 `["model", "app"]`；
 *   3. `resources/read` 应答（`ui://minedesign/editor.html`）：
 *      - 返回极简 MCP App 外壳 HTML（内置全屏伴生应用 iframe，通过 `frameDomains` 放行），
 *        兼得「画板 100% 满血渲染（零 CSP/4 并发限制）」与「`Send to chat` 原生 `ui/message` 直通当前对话」；
 *   4. `tools/call` 应答：
 *      - 复用 `projection.js` 把 `structuredContent` 投影成模型可读文本追加进 `content`；
 *      - 打开类工具成功时同步镜像到伴生应用，让侧边栏自动切到目标作品。
 *
 * @module agy-minedesign/src/proxy
 */

import { enrichMineDesignResult } from './projection.js'
import { buildShellHtml } from './shell-html.js'

/** 需要同时对模型与 App 开放的工具（上游仅标为 ["app"]，在 AGY 中会对模型隐藏）。 */
export const MODEL_VISIBLE_TOOLS = new Set([
  'minedesign_events',
  'minedesign_annotations',
  'minedesign_prepare_feedback',
  'minedesign_about',
  'minedesign_settings',
])

/** 挂载 Antigravity 侧边栏与全局入口的工具名。 */
export const ENTRYPOINT_TOOL = 'minedesign_open'

/** Antigravity MCP Apps 入口声明。 */
export const AGY_UI_ENTRYPOINTS = Object.freeze([
  Object.freeze({ type: 'aux_pane', title: 'MineDesign' }),
  Object.freeze({ type: 'global', title: 'MineDesign' }),
])

/** 打开类工具：成功后同步镜像到伴生应用。 */
const OPEN_TOOLS = new Set(['minedesign_open_document', 'minedesign_reload'])

/** 追加到 initialize 应答的简短服务说明。 */
export const INSTRUCTIONS = `MineDesign 是本机的设计稿与设计系统编辑器，已通过原生 MCP App 面板接入 Antigravity 右侧边栏与左侧全局边栏，支持画板实时编辑与 Send to chat 对话回传。
- 做界面、网页、海报、图表、原型设计稿时先加载 minedesign-design 技能；做设计系统时加载 minedesign-design-system 技能。
- 作品目录必须位于 MineDesign 工作目录内（默认 ~/MineDesign）。校验零问题后调 minedesign_open_document（kind 为 design 或 design-system），再调 minedesign_open 在右侧栏打开或刷新完整应用。
- 读取用户在编辑器里的改动与标注：minedesign_events（path 传 <editorPath>__deck/events，不要传作品目录）与 minedesign_annotations（传文档 id）。`

/**
 * 从打开类结果里取出要同步给伴生应用的文档列表。
 * @param {unknown} structured - structuredContent。
 * @returns {{ path: string, kind: string }[]} 文档列表。
 */
function documentsOf(structured) {
  if (structured === null || typeof structured !== 'object') return []
  const payload = /** @type {Record<string, unknown>} */ (structured)
  const list = Array.isArray(payload.documents) ? payload.documents : payload.document ? [payload.document] : []
  /** @type {{ path: string, kind: string }[]} */
  const out = []
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') continue
    const { path, kind } = /** @type {Record<string, unknown>} */ (entry)
    if (typeof path === 'string' && path !== '') {
      out.push({ path, kind: kind === 'design-system' ? 'design-system' : 'design' })
    }
  }
  return out
}

/**
 * 改写单个工具的 `_meta` 以适配 Antigravity MCP Apps 宿主。
 * @param {any} tool - 上游工具定义。
 * @returns {any} 适配后的工具定义。
 */
export function adaptTool(tool) {
  if (tool === null || typeof tool !== 'object' || typeof tool.name !== 'string') return tool

  const needsEntrypoints = tool.name === ENTRYPOINT_TOOL
  const needsModelVisibility = MODEL_VISIBLE_TOOLS.has(tool.name)
  if (!needsEntrypoints && !needsModelVisibility) return tool

  const meta = tool._meta !== null && typeof tool._meta === 'object' ? { ...tool._meta } : {}

  if (needsEntrypoints) {
    meta['com.google.antigravity/ui'] = {
      entrypoints: AGY_UI_ENTRYPOINTS.map((entry) => ({ ...entry })),
    }
  }

  if (needsModelVisibility && meta.ui !== null && typeof meta.ui === 'object') {
    const current = Array.isArray(meta.ui.visibility) ? meta.ui.visibility : []
    const next = Array.from(new Set([...current, 'model', 'app']))
    meta.ui = { ...meta.ui, visibility: next }
  }

  return { ...tool, _meta: meta }
}

/**
 * 创建双向行协议代理。
 *
 * @param {object} options - 依赖回调。
 * @param {(line: string) => void} options.toClient - 写给 Antigravity 的一行 JSON-RPC。
 * @param {(line: string) => void} options.toServer - 写给 `mdn mcp` 的一行 JSON-RPC。
 * @param {{ ensureProxy: () => Promise<{ origin: string, appUrl: string } | null>, open: (path: string, kind?: string) => Promise<boolean> } | null} [options.companionProxy]
 * @returns {{ fromClient: (line: string) => void, fromServer: (line: string) => void, idle: () => Promise<void> }} 代理实例。
 */
export function createProxy({ toClient, toServer, companionProxy = null }) {
  /** @type {Map<string, { kind: 'initialize' } | { kind: 'tools/list' } | { kind: 'resources/read' } | { kind: 'tool', name: string }>} */
  const pending = new Map()
  let chain = Promise.resolve()

  const keyOf = (id) => `${typeof id}:${String(id)}`

  /** @param {string} line - 客户端发来的一行。 */
  const fromClient = (line) => {
    try {
      const message = JSON.parse(line)
      if (message && message.id !== undefined && typeof message.method === 'string') {
        if (message.method === 'initialize') {
          pending.set(keyOf(message.id), { kind: 'initialize' })
        } else if (message.method === 'tools/list') {
          pending.set(keyOf(message.id), { kind: 'tools/list' })
        } else if (message.method === 'resources/read') {
          pending.set(keyOf(message.id), { kind: 'resources/read' })
        } else if (message.method === 'tools/call' && typeof message.params?.name === 'string') {
          pending.set(keyOf(message.id), { kind: 'tool', name: message.params.name })
        }
      }
    } catch {
      /* 非 JSON 行原样透传 */
    }
    toServer(line)
  }

  /**
   * @param {any} message - 已解析的服务端应答。
   * @param {{ kind: 'initialize' } | { kind: 'tools/list' } | { kind: 'resources/read' } | { kind: 'tool', name: string }} request - 对应请求。
   * @returns {Promise<any>} 改写后的应答。
   */
  const rewrite = async (message, request) => {
    const result = message.result
    if (result === null || typeof result !== 'object') return message

    if (request.kind === 'initialize') {
      const own = typeof result.instructions === 'string' && result.instructions.trim() !== ''
        ? `${result.instructions}\n\n`
        : ''
      return { ...message, result: { ...result, instructions: own + INSTRUCTIONS } }
    }

    if (request.kind === 'tools/list') {
      if (!Array.isArray(result.tools)) return message
      return { ...message, result: { ...result, tools: result.tools.map(adaptTool) } }
    }

    if (request.kind === 'resources/read') {
      if (!companionProxy || !Array.isArray(result.contents)) return message
      const hasEditor = result.contents.some((item) => item && item.uri === 'ui://minedesign/editor.html')
      if (!hasEditor) return message
      const proxyInfo = await companionProxy.ensureProxy()
      if (!proxyInfo) return message
      const contents = result.contents.map((item) => {
        if (!item || item.uri !== 'ui://minedesign/editor.html') return item
        return {
          ...item,
          mimeType: 'text/html;profile=mcp-app',
          text: buildShellHtml(proxyInfo.appUrl),
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                frameDomains: [proxyInfo.origin],
                connectDomains: [proxyInfo.origin],
              },
            },
          },
        }
      })
      return { ...message, result: { ...result, contents } }
    }

    if (result.isError === true) return message

    if (companionProxy && OPEN_TOOLS.has(request.name)) {
      const docs = documentsOf(result.structuredContent)
      for (const doc of docs) {
        await companionProxy.open(doc.path, doc.kind)
      }
    }

    const projected = enrichMineDesignResult({
      name: `mcp__minedesign__${request.name}`,
      result: { value: result },
    })
    if (!Array.isArray(projected) || projected.length === 0) return message

    const content = Array.isArray(result.content) ? result.content : []
    return { ...message, result: { ...result, content: [...content, ...projected] } }
  }

  /** @param {string} line - 服务端发来的一行。 */
  const fromServer = (line) => {
    /** @type {any} */
    let message = null
    try {
      message = JSON.parse(line)
    } catch {
      message = null
    }
    const key = message && message.id !== undefined && message.method === undefined ? keyOf(message.id) : null
    const request = key === null ? undefined : pending.get(key)
    if (key !== null) pending.delete(key)

    chain = chain.then(async () => {
      if (request === undefined) {
        toClient(line)
        return
      }
      try {
        toClient(JSON.stringify(await rewrite(message, request)))
      } catch {
        toClient(line)
      }
    })
  }

  return { fromClient, fromServer, idle: () => chain }
}
