# MineDesign in Antigravity

MineDesign 是本机的设计稿与设计系统编辑器，已通过原生 MCP App 面板接入 Antigravity 右侧边栏（`aux_pane`）和左侧全局边栏（`global`），支持完整画板渲染与 `Send to chat` 对话回传。

## 路由规则

- 用户要做界面、网页、海报、信息图、示意图、原型等视觉设计稿，或按标注修改已有设计稿时，优先使用 `minedesign-design` 技能。
- 用户要新建、整理或迭代设计系统时，优先使用 `minedesign-design-system` 技能。
- 用户要直接打开 MineDesign 面板或查看某份作品时，使用 `minedesign-open` 技能。

## 关键约束

- 所有 MineDesign 作品目录必须位于 MineDesign 工作目录内（默认 `~/MineDesign`，以 `~/.minedesign/install.json` 为准），否则 `minedesign_open_document` 会拒绝。
- 校验零问题（`design_check` / `design_system_check`）后，先调 `minedesign_open_document`，再调 `minedesign_open` 让右侧边栏自动打开或刷新完整应用。
- 读取用户在编辑器里的改动用 `minedesign_events`（`path` 传 `<editorPath>__deck/events`，不要传作品目录）；读取标注用 `minedesign_annotations`（传文档 `id`）。
- 读写作品文件一律使用 `read_file` / `write_file` / `edit_file`，不用 shell 重定向写。
