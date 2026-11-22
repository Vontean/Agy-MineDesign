---
name: minedesign-open
description: 打开 MineDesign：在 Antigravity 右侧边栏打开 MineDesign 完整应用，可带一个作品目录路径直接打开对应的设计稿或设计系统。用户说"打开 MineDesign""在侧边栏看看这份设计稿"时用。
---

# 打开 MineDesign

目标：让用户在 Antigravity 右侧边栏里直接看到 MineDesign 完整应用，并定位到目标作品。

1. **判断是否有指定作品**：
   - 若用户指定了目录：检查目录下含 `design-system.json` → `kind: "design-system"`；含 `canvas.json` → `kind: "design"`；若两者都不存在，照实告知这不是 MineDesign 作品并停下。
   - 若未指定目录但当前对话正在编辑某份 MineDesign 作品：使用该作品目录。
   - 都没有：跳到第 3 步直接打开应用首页。
2. **加载作品**：调用 `minedesign_open_document`（`path` 为绝对路径，`kind` 见上）。若路径不在 MineDesign 工作目录（默认 `~/MineDesign`）内被拒绝，照实告知工作目录位置。
3. **唤起侧边栏**：调用 `minedesign_open`（空参数 `{}`），让 Antigravity 在右侧辅助面板打开或刷新 MineDesign 完整应用。
4. 用一句话告知用户已打开的内容；若侧边栏未自动展开，提示用户可点击右侧栏 `+` 菜单中的 **MineDesign** 打开。绝不编造链接或路径。
