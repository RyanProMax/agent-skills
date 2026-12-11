# UI 出稿

1. 找到用户指定的页面、原稿文件或已有实现。列明本次允许修改的属性。只做配色对比时，所有版本共用完整页面、内容、布局、图表、字号、留白和渲染尺寸。明确总版本数，将候选分给两路，避免每路重复制作全套。
2. 主线程并行派两位 worker，使用当前线程的模型。每份 brief 第一行是 `[worker]`，包含项目、基稿、约束、指定技能的绝对路径和独立输出路径。worker 直接完成自己的一路。
   - Impeccable 读取本技能目录下的 `.agents/skills/impeccable/SKILL.md`，产出放目标项目的 `designs/<页面>/impeccable/`。
   - Hallmark 读取本技能目录下的 `.agents/skills/hallmark/SKILL.md`，产出放目标项目的 `designs/<页面>/hallmark/`。
3. 每路交付可独立打开的 HTML、桌面截图、手机截图。截图使用独立的 Playwright Chromium headless shell 或远程测试环境。在 Mac 上运行会自行查找 Chrome 的工具前，显式指定并确认测试浏览器路径（例如 Hallmark 的 `CHROME_PATH`）；缺少安全的渲染环境时，交付 HTML 并注明尚缺哪些截图。
4. 并排交稿，用一句话解释各自的结构取舍。配色任务则解释颜色取舍。用户选定后再动产品源码。
