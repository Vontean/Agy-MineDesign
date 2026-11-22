---
name: minedesign-design-system
description: 用户要创建、提取、整理或迭代设计系统（Design System：色彩、字体、间距、圆角、组件规范）时用：在 MineDesign 工作目录编写 design-system.json 及相关规范画板，校验通过后在 Antigravity 侧边栏的 MineDesign 中打开预览与标注。
---

# MineDesign 设计系统（Antigravity 适配）

## 第一步：运行期只读本机上游技能正文

本技能不复制上游正文，以确保 MineDesign 升级后自动生效。开始执行前，**先用 `read_file` 读取本机上游技能文件**：

- 首选路径：`~/.minedesign/marketplace/plugins/minedesign/skills/design-system/SKILL.md`
- 若上游文档引用了 `references/...`，同样直接从 `~/.minedesign/marketplace/plugins/minedesign/skills/design-system/references/` 读取。
- 若读取失败（说明本机未安装 MineDesign），停止并提示用户先执行 `npx @vontean/minedesign plugin install`。

## 第二步：遵循 Antigravity 适配规则（优先于上游中的「Codex 适配」）

1. **无 Codex Space**：当前环境是 Antigravity，不存在 `space_list` 和「设计稿卡片」。跳过 Space 相关步骤，直接在 MineDesign 工作目录（默认 `~/MineDesign`，可在 `~/.minedesign/install.json` 确认）和用户指定目录中操作。
2. **校验与打开侧边栏**：
   - 编写或更新完成后，先跑 `design_system_check` 直到零问题。
   - 调 `minedesign_open_document`（`kind: "design-system"`，`path` 为工作目录内的绝对路径）。
   - 接着调一次 `minedesign_open`（空参数 `{}`），在 Antigravity 右侧边栏打开或刷新 MineDesign 完整应用。
3. **读取用户反馈**：
   - 标注用 `minedesign_annotations`（参数为文档 `id`），画板外部改动用 `minedesign_events`（`path` 传 `<editorPath>__deck/events`，不要传作品目录）。
4. **文件操作**：读写文件一律使用 `read_file` / `write_file` / `edit_file`。
