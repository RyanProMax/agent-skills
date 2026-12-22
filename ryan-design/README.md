# Ryan Design

Ryan 的个人产品 UI 出稿配置。Impeccable 和 Hallmark 分别出稿；修改现有设计时，两路共用基稿和修改范围。个人偏好在 [preferences.md](references/preferences.md)，具体流程在 [ui-drafts.md](references/ui-drafts.md)。

## 在新设备安装

需要 Git、Python 3、Node.js 22.20 或更高版本及 npm。在 macOS 运行：

```sh
git clone https://github.com/RyanProMax/agent-skills.git
cd agent-skills
./ryan-design/scripts/bootstrap install --launchd
```

在 Linux 或只需手动同步的 Mac 上，运行 `./ryan-design/scripts/bootstrap install`。安装程序从本仓库的 `main` 恢复锁定版本，将入口链接到 `~/.agents/skills/ryan-design`，并将 UI 出稿路由写入 Codex 用户级 `AGENTS.md`。已有软链接会保留。用 `--agents-file PATH` 可以指定其他指令文件。

在新会话里说「给首页出两份设计稿」或点名 `$ryan-design` 即可。单独复制 `SKILL.md` 或只运行通用 `skills add` 会缺少这里的依赖恢复和用户级路由步骤。

## 更新

- [每周检查](../.github/workflows/ryan-design.yml)在周一 04:17 UTC 从 [package.json](package.json) 声明的两个上游目录解析版本。技能内容变化时，任务会在干净目录恢复并验证候选依赖，然后直接向 `main` 推送新的 [skills-lock.json](skills-lock.json)。也可在 GitHub Actions 手动运行。
- `--launchd` 在登录时和每天当地时间 10:00 检查 `main`。每个版本单独安装，两个依赖都就绪后才切换入口。网络或校验失败时继续使用已激活的版本，下次检查重试。
- 手动更新可在任意目录执行 `~/.agents/skills/ryan-design/scripts/bootstrap update`。macOS 定时任务名为 `com.ryan-design.update`；日志默认写入 `~/.local/state/ryan-design/update.log`。设置了 `XDG_STATE_HOME` 时，状态和日志在该目录下的 `ryan-design/`。

## 维护者本地验证

在本目录运行 `node --test tests/*.test.mjs`。交互测试需要将 `RYAN_DESIGN_PLAYWRIGHT` 设为本机 Playwright 或 playwright-core 模块的绝对路径，`RYAN_DESIGN_SHELL` 设为独立 Playwright Chromium 的 `chrome-headless-shell` 可执行文件。未配置时跳过浏览器用例。只读[复用检查](references/component-reuse.md)和[离线调参](references/tweaks.md)脚本仅依赖 Node 内置模块。

从本目录运行 `npm ci --ignore-scripts` 和 `npx --no-install skills sync --frozen-lockfile -a codex -y` 可恢复当前锁定版本。要重算候选版本，运行 `node scripts/refresh-lock.mjs`。技能安装在本目录的 `.agents/skills/`，项目锁和 npm 锁随 Git 提交。
