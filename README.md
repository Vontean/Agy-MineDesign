# AgyMDN · MineDesign for Antigravity

把本机已安装的 **MineDesign** 接入 **Antigravity (AGY)** 桌面端：采用 **原生 MCP App 外壳 + 伴生回环反代 iframe** 融合架构，在右侧辅助面板（`aux_pane`）和左侧全局边栏（`global`）中同时实现 **完整画板渲染** 与 **原生 `Send to chat` 对话回传**。

## 为什么采用融合架构

- **纯 MCP App**：Antigravity 的 `about:srcdoc` 沙箱禁用嵌套 `srcdoc` 画板并限制 4 个并发工具调用，导致画板停在骨架屏。
- **纯 Sidecar**：画板可以渲染，但 Sidecar 面板没有 `ui/message` 通道，无法 `Send to chat`。
- **融合架构（本插件）**：
  1. 外层是 Antigravity 原生 MCP App（`ui://minedesign/editor.html`，仅 ~60 行外壳），负责握住 Antigravity 官方 `ui/message`（`Send to chat` 直通当前对话）、`hostContext` 主题同步与 `aux_pane` / `global` 入口。
  2. 外壳通过 `_meta.ui.csp.frameDomains` 官方放行本机回环反代端口（`http://127.0.0.1:<port>`），在全屏子 iframe 中运行完整 MineDesign 伴生应用（走原生 HTTP + SSE，零 CSP 拦截、零并发上限）。
  3. 反代层在内存中为子 iframe 注入轻量跨帧桥：画板点击 **`Send to chat`** 时通过 `postMessage` 转发给外层 MCP App，再经 `ui/message` 直接发进当前 Antigravity 对话。

本插件**全程只读本机已安装的 MineDesign**，绝不修改 `~/.minedesign` 或 Codex 配置。

## 快速安装

前置条件：
- Node.js ≥ 20（MineDesign 建议 ≥ 22.18）
- 已安装本机 MineDesign：`npx @vontean/minedesign plugin install`

将插件目录软链接到 Antigravity 全局插件目录即可：

```bash
git clone https://github.com/<your-user>/Agy-MineDesign.git
cd Agy-MineDesign
ln -s "$(pwd)/plugins/minedesign" ~/.gemini/config/plugins/minedesign
```

## 开发与测试

```bash
node --test plugins/minedesign/test/*.test.mjs
```

许可：[MIT](LICENSE)。
