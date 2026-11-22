/**
 * 生成 Antigravity MCP App 的极简自包含外壳 HTML。
 *
 * 职责：
 * 1. 与 Antigravity 宿主完成标准 SEP-1865 MCP Apps JSON-RPC 握手（`ui/initialize` + `ui/notifications/initialized`）；
 * 2. 用全屏 iframe 加载本地回环反代上的 MineDesign 完整伴生应用（由 `_meta.ui.csp.frameDomains` 放行）；
 * 3. 转发子 iframe 的 `agy:send-message` → 宿主 `ui/message`，把 `Send to chat` 原生直通当前对话；
 * 4. 转发宿主的 `hostContext`（深浅主题/CSS 变量/语言）与 `tool-result`（切换当前作品）到子 iframe。
 *
 * @module agy-minedesign/src/shell-html
 */

/**
 * @param {string} iframeUrl - 本地反代后的 MineDesign 伴生应用地址。
 * @returns {string} 自包含 HTML 文档。
 */
export function buildShellHtml(iframeUrl) {
  const safeUrl = JSON.stringify(iframeUrl)
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>MineDesign</title>
<style>
  html, body, iframe {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    border: 0;
    overflow: hidden;
    background: var(--color-background-primary, #141414);
  }
</style>
</head>
<body>
<iframe id="mdn" allow="clipboard-read; clipboard-write"></iframe>
<script>
(() => {
  const frame = document.getElementById("mdn");
  const pendingHost = new Map();
  let nextId = 1;
  let hostContext = null;
  let latestDoc = null;

  function postToHost(msg) {
    window.parent.postMessage(msg, "*");
  }

  function requestHost(method, params) {
    const id = nextId++;
    return new Promise((resolve) => {
      pendingHost.set(id, resolve);
      postToHost({ jsonrpc: "2.0", id, method, params });
    });
  }

  function forwardToInner(msg) {
    if (frame.contentWindow) {
      frame.contentWindow.postMessage(msg, "*");
    }
  }

  window.addEventListener("message", async (event) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;

    // 1. 来自子 iframe（MineDesign 伴生应用）的消息
    if (event.source === frame.contentWindow) {
      if (data.type === "agy:inner-ready") {
        if (hostContext) forwardToInner({ type: "agy:host-context", context: hostContext });
        if (latestDoc) forwardToInner({ type: "agy:open-doc", doc: latestDoc });
        return;
      }
      if (data.type === "agy:send-message") {
        const res = await requestHost("ui/message", data.payload);
        const result = res && res.error ? { isError: true, error: res.error } : (res && res.result) || { isError: false };
        forwardToInner({ type: "agy:send-message-result", id: data.id, result });
        return;
      }
      if (data.type === "agy:open-link") {
        const res = await requestHost("ui/open-link", data.payload);
        const result = res && res.error ? { isError: true, error: res.error } : (res && res.result) || { isError: false };
        forwardToInner({ type: "agy:open-link-result", id: data.id, result });
        return;
      }
      return;
    }

    // 2. 来自 Antigravity 宿主的 JSON-RPC 应答
    if (data.jsonrpc === "2.0" && data.id !== undefined && data.method === undefined) {
      const resolve = pendingHost.get(data.id);
      if (resolve) {
        pendingHost.delete(data.id);
        resolve(data);
      }
      return;
    }

    // 3. 来自 Antigravity 宿主的 JSON-RPC 请求/通知
    if (data.jsonrpc === "2.0" && typeof data.method === "string") {
      if (data.method === "ping" && data.id !== undefined) {
        postToHost({ jsonrpc: "2.0", id: data.id, result: {} });
        return;
      }
      if (data.method === "ui/notifications/host-context-changed" && data.params) {
        hostContext = Object.assign({}, hostContext || {}, data.params);
        forwardToInner({ type: "agy:host-context", context: hostContext });
        return;
      }
      if (data.method === "ui/notifications/tool-result" && data.params) {
        const sc = data.params.structuredContent;
        const doc = sc && (sc.document || (Array.isArray(sc.documents) && sc.documents[0]));
        if (doc && doc.id) {
          latestDoc = doc;
          forwardToInner({ type: "agy:open-doc", doc });
        }
      }
    }
  });

  // 完成 SEP-1865 握手后加载伴生应用 iframe
  (async () => {
    const initRes = await requestHost("ui/initialize", {
      protocolVersion: "2026-01-26",
      appInfo: { name: "MineDesign", version: "0.1.0" },
      appCapabilities: {},
    });
    if (initRes && initRes.result && initRes.result.hostContext) {
      hostContext = initRes.result.hostContext;
    }
    postToHost({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
    frame.src = ${safeUrl};
  })();
})();
</script>
</body>
</html>`
}
