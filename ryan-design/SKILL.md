---
name: ryan-design
description: Ryan 的个人产品 UI 设计入口。用于页面和交互出稿、改版、高保真原型、配色对比、设计稿调参和组件一致性检查。Impeccable 与 Hallmark 共用项目规范，各自出稿。
---

# Ryan Design

先确定项目、平台、当前页面和这次允许改变的属性。读取用户指定的基稿、项目 `DESIGN.md`、主题和相关组件。用户明确要求优先，已有设计沿用项目约定。没有规范时从同类页面提取，空缺项再使用建议值。

- 出稿或调整原稿时，按[出稿流程](references/ui-drafts.md)执行。两路共用[设计变量](references/design-tokens.md)和可复用组件，按需查[平台指南](references/platform-guidelines.md)、[间距与布局](references/spacing-layout.md)、[个人偏好](references/preferences.md)。需要调参时使用[离线面板](references/tweaks.md)。
- 直接实现定稿时，跳过出稿和选稿。先按[组件复用](references/component-reuse.md)查影响范围，再按[视觉验收](references/visual-qa.md)检查改动。只做审计时给出证据与建议，保持项目只读。
- 已分派的 worker 仅执行 brief 指定的一路。以本文件真实父目录为技能根目录，项目路径单独传入。两路依赖锁定在技能根目录的 `.agents/skills/` 下。
