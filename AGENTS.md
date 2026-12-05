# Dentglide

## Project scope

This repository contains the **Dentglide** Android app and its Galaxy S24 Ultra browser preview. Apply fixes, features, and verification in this repository.

## Mockup-first workflow

For each request to change Dentglide, ask before implementation whether the user wants to try a live mockup first. Use a question such as “Would you like a live Galaxy S24 Ultra mockup first, or should I implement the change directly?” If the user already chose a mockup or authorized implementation, follow that choice.

For a mockup, open the relevant screen in the Galaxy S24 Ultra preview below and leave the tab available for the user to try. Use fictional records when the flow needs data. Keep the mockup separate from the mobile app’s implementation until the user approves it. A request to implement an approved mockup is authorization to proceed.

## Codex browser preview

When showing the Dentglide mobile preview in the Codex browser, use `http://127.0.0.1:5173/preview/s24-ultra.html`. The page keeps the app at the Galaxy S24 Ultra portrait size of 384 × 832 CSS pixels across reloads and browser panel resizing. Open or reuse that tab and leave it available for the user to browse.

### Open the latest mockup

“Can you open the mockup please”, “start the mockup”, and equivalent requests trigger these checks every time, including when a preview tab is already open. Honor any version, mockup, or screen the user names.

1. **Choose the source.** Check the active branch and worktrees with `git worktree list` and inspect `git status --short --branch --untracked-files=all` in the relevant checkout. Use the current request and recent development history to identify the active work. Prefer its working copy, including staged edits, unstaged edits, new mockup files, and local commits ahead of the remote. If a remote is configured, check its default branch for newer commits. When there is no active local development, serve the latest verified default-branch commit. If the repository has no remote or the remote is unreachable, use the best local version and say which revision you could verify. Use an isolated worktree if needed to preserve local edits.
2. **Choose the preview and screen.** Inspect the relevant changes, the Galaxy wrapper’s mockup mappings, and the browser and Android entry points. For an active standalone prototype, open its matching `?mockup=` variant at the feature’s entry screen. For integrated Android work, use the app-backed preview with the current feature enabled. Open the requested screen if specified, otherwise use the active prototype’s entry screen or `#/today` for the app-backed preview.
3. **Verify the running preview.** Confirm the server on port 5173 serves the selected worktree and reflects its current files before reusing it. If needed, start `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort` from that worktree. Open or reuse the Galaxy tab, check a visible control or interaction specific to the current feature when applicable, and leave the tab on the intended screen. If the browser cannot show the latest feature, explain the limitation. Preserve existing fictional records and wait for feedback before editing the mockup or Android app.
4. **Identify the version opened.** Give the branch and short commit in the reply and mention any uncommitted changes included in the preview.
