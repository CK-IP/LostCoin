# Contributing to LostCoin

## Git Workflow

1. Create a branch from `main`:
   - `feature/description`: new features
   - `fix/description`: bug fixes
   - `docs/description`: documentation
2. Commit with clear, conventional messages (e.g. `feat: add usage log`, `fix: quarterly reset date`)
3. Push and open a pull request

## Pull Request Process

1. Open a PR with a clear description and `Refs #X` for the issue
2. Review: Chris (owner) reviews; automated red-team review runs in the build pipeline
3. Squash merge to keep history clean

## Code Standards

- **Never commit secrets or real financial details**: use `.env` files (gitignored)
- **Include `.env.example`** when settings are needed
- **Document dependencies** in the app's dependency file
- **Clear READMEs**: someone new should be able to set up and use the app
