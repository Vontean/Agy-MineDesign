---
name: minedesign-design
description: 用户要做界面、网页、海报、图表或信息图、示意图、原型这类视觉设计稿时用：在 MineDesign 工作目录写一份设计稿（canvas.json 加每块画板一个 .dc.html），校验通过后在 Antigravity 侧边栏的 MineDesign 中打开，供用户预览、编辑与标注。也用于按用户的意见或设计稿标注修改已有设计稿。幻灯片和视频动效不用它。
---

# MineDesign 设计稿（Antigravity 适配）

## 第一步：运行期只读本机上游技能正文

本技能不复制上游正文，以确保 MineDesign 升级后自动生效。开始执行前，**先用 `read_file` 读取本机上游技能文件**：

- 首选路径：`~/.minedesign/marketplace/plugins/minedesign/skills/design/SKILL.md`
- 若上游文档引用了 `references/...`，同样直接从 `~/.minedesign/marketplace/plugins/minedesign/skills/design/references/` 读取。
- 若读取失败（说明本机未安装 MineDesign），停止并提示用户先执行 `npx @vontean/minedesign plugin install`。

## 第二步：遵循 Antigravity 适配规则（优先于上游中的「Codex 适配」）

1. **无 Codex Space**：当前环境是 Antigravity，不存在 `space_list` 和「设计稿卡片」。跳过所有 Space 相关步骤，直接在 MineDesign 工作目录（默认 `~/MineDesign`，可在 `~/.minedesign/install.json` 确认）和用户指定目录中查找或创建作品。
2. **工具调用**：通过 `minedesign_minedesign` MCP Server 提供的工具（`design_check`、`design_import_asset`、`minedesign_open_document`、`minedesign_open`、`minedesign_events`、`minedesign_annotations` 等）操作。
3. **打开与刷新侧边栏**：
   - 写完或改完作品后，先跑 `design_check` 直到零问题。
   - 调 `minedesign_open_document`（`kind: "design"`，`path` 为工作目录内的绝对路径）。
   - 接着调一次 `minedesign_open`（空参数 `{}`），触发 Antigravity 右侧边栏自动打开或刷新 MineDesign 完整应用。
4. **读取用户反馈**：
   - 用户在侧边栏编辑器中留下的评论可直接点 `Send to chat` 发进当前对话，或由你调 `minedesign_annotations`（参数为文档 `id`）读取。
   - 用户在画板上做的直接改动，调 `minedesign_events` 读取（`path` 传 `<editorPath>__deck/events`，形如 `/design/<grant>/__deck/events`，**不要传作品目录**）。
5. **文件操作**：读写作品文件一律使用 `read_file` / `write_file` / `edit_file`，不要用 shell 重定向。
