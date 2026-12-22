# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Overview

LostCoin is Chris's personal tracker for things that are easy to forget: credit card credits, class packs, gift cards, lounge passes, subscriptions, household inventory (e.g. water filters) and maintenance due dates (e.g. car inspection). It logs each spend, shows what's left, and shows reminders as phone notifications from the Android app before something is due. Android app first; a computer view is nice to have. See `docs/domain.md`.

Personal project in a public GitHub repo (CK-IP/LostCoin): anyone can read it, so never commit real card numbers, account logins, signing keys or other secrets; items live only on the phone.

## Tools

| Tool | Folder | Status |
|---|---|---|
| LostCoin app | `lostcoin/` | Android app (Capacitor) with phone reminders; web version on GitHub Pages |

## Repo Layout

```
.claude/board.json   GitHub Projects board link
.track.json          /track settings (guides, later the test command)
docs/domain.md       Domain rules and terminology: read before planning any change
.github/workflows/   pages.yml (web publishing), android.yml (Android checks and releases)
lostcoin/            App code
lostcoin/android/    Capacitor Android app
```

## Development Workflow

Build changes with `/track <issue number or idea>`. It reads `docs/domain.md` (listed in `.track.json`) before planning. Branches: `feature/`, `fix/`, `docs/`; conventional commit messages.

## Adding a New Tool

Create a folder at the root with its own README, add it to the tools table here and in `README.md`. See [CONTRIBUTING.md](CONTRIBUTING.md).
