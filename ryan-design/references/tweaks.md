# 离线调参

适合让用户在同一页面比较间距、图形、字号、字重、描边或颜色。只开放用户允许的维度。纯配色任务只留颜色控件。已有面板满足要求就直接复用。

1. 在独立 HTML 的 `:root` 声明变量，在实际样式用 `var(--变量)` 引用。用项目值作为初值。图形大小与热区分开绑定。两路共用同一份本地 `controls.json`，从下例裁去无关项并替换为实际取值。

```json
{
  "controls": {
    "--page-x": { "label": "左右留白", "values": ["16px", "20px", "24px"] },
    "--group-gap": { "label": "组间距", "values": ["16px", "24px", "32px"], "density": true },
    "--icon": { "label": "图标大小", "values": ["20px", "24px", "28px"] },
    "--stroke": { "label": "描边", "values": ["1.4", "1.6", "1.8"] },
    "--size": { "label": "正文字号", "values": ["14px", "16px", "18px"] },
    "--weight": { "label": "字重", "values": ["400", "500", "600"] },
    "--expense": { "label": "支出色", "color": true }
  },
  "theme": true,
  "grid": 4
}
```

2. 刻度用同单位递增字符串，包含变量初值。`density` 只给一起调节的间距。初值放在首末档之间，紧凑和宽松分别选首档和末档，标准恢复初值。颜色初值写成六位十六进制。`theme` 仅在稿件支持根元素 `data-theme="light"` 和 `data-theme="dark"` 时启用。`grid` 指定参考网格的 CSS 像素大小，在目标元素加 `data-ryan-measure="gap"` 或 `data-ryan-measure="padding-left"` 可标注计算值。
3. 默认“看初稿”临时恢复调参前的设计。要对照真实旧版，在同一文档按 `html[data-ryan-original]` 切换原版和新版，验证内容一致后再加顶层 `"original": true`。不要将初稿标为旧版。
4. 为每路生成一个新文件。脚本只读取 HTML 与本地 JSON，输出到原稿同一目录，拒绝覆盖。不要把脚本注入生产源码。生成后离线打开交互稿，核对面板提示和控件实际效果。

```sh
node "$SKILL_DIR/scripts/add-tweaks.mjs" "$DRAFT/index.html" "$CONTROLS" "$DRAFT/interactive.html"
```

5. 交互稿可移动面板、查看标注、重置或复制调整后的 CSS 变量 JSON。剪贴板不可用时可手动复制。调整只存在于当前页面，刷新前复制参数。用户确认后将选定值映射回项目原有变量与单位，检查共用页面。
