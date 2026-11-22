# MineDesign Plugin for Antigravity

将本机已安装的 MineDesign（`@vontean/minedesign`）接入 Antigravity：

- **右侧栏与全局入口**：点击侧边栏 `+` → **MineDesign** 或左侧全局入口直接打开完整应用。
- **15 个本地 MCP 工具**：自动连接本机 `mdn mcp`，支持校验、打开作品、读取标注与外部改动。
- **三个内置技能**：`minedesign-design`、`minedesign-design-system`（运行期只读本机上游正文，不复制）、`minedesign-open`。

## 环境变量（可选）

| 环境变量 | 作用 |
|---|---|
| `MINEDESIGN_HOME` | MineDesign 数据目录，默认 `~/.minedesign` |
| `MINEDESIGN_WORKSPACE` | 作品目录，默认读取 `~/.minedesign/install.json` 或 `~/MineDesign` |
| `MINEDESIGN_CLI` | 显式指向 `dist/cli.mjs`（排查用） |
| `MINEDESIGN_NODE` | 显式指定 Node.js 可执行文件路径 |
