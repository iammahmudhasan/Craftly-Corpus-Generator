# Project Git Workflow

Whenever code or project files are modified in this repository:

1. Verify the changes (run relevant build, typecheck, or tests when applicable).
2. Inspect `git status` and `git diff` to ensure no unintended files, build artifacts, or secrets (such as `.env`) are staged.
3. Verify the `origin` remote points to `https://github.com/iammahmudhasan/Craftly-Corpus-Generator.git`.
4. Stage the relevant changes, create a clear commit message, and push to `origin` on the active branch (default: `main`).
