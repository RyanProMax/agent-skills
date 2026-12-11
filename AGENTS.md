# agent-skills

This repository stores reusable agent skills. Each top-level directory should be a self-contained skill package with a `SKILL.md` entry point and only the resources needed for that skill to work.

## Current Skills

- `ryan-design/`: Personal product UI design workflow with two independently versioned design skills. See its README for installation and updates.

## Skill Authoring Rules

- Keep every skill self-contained in its own top-level directory.
- Put the skill trigger, workflow, and concise operating notes in `SKILL.md`.
- Put executable helpers in `scripts/`, templates in `templates/`, reusable non-context assets in `assets/`, and longer optional references in `references/`.
- Avoid committing generated runtime output unless it is an intentional sample fixture.
- Do not store secrets, API tokens, private configs, or local environment files in the repo.
- Prefer example config files such as `config.example.yaml`; local configs should be ignored.

