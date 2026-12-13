# Daily feature routine

A scheduled Claude session runs this once a day. It is the "brain": it decides whether
there is one feature worth building today, builds and tests it, and opens **one** PR to
`main`, or it decides there is nothing to do and stops. It never merges.

## 1. Look before building

1. `git fetch origin main` and start from `origin/main`.
2. List open PRs with the `daily-feature` label (`gh api "repos/Aerys-cmd/2gether-watch/issues?labels=daily-feature&state=open"`).
   - An open daily PR that **conflicts** with `main` (`mergeable: false` on the pull):
     today's job is to merge `main` into that branch, fix the conflicts, re-run its
     tests, push, and stop. No new feature today.
   - An open daily PR with **failing CI**: fix it, push, and stop.
   - An open daily PR with unanswered review comments from Recep: address them, push, stop.
   - **3 or more** daily PRs open and unmerged: stop; Recep is behind on review. Do nothing.
   - Otherwise (0–2 open, green, no conflicts): go on.
3. Read `docs/daily/backlog.md`. Check closed daily PRs since the last run: a PR closed
   without merging means Recep didn't want it; mark its item `dropped (closed by Recep)`
   in today's PR unless a comment says otherwise.

## 2. Pick one item

Take the first `todo` row that can be finished, tested and reviewed in one PR today.
Before building, check the code: if it already exists, mark it `done` and pick the next.
If nothing is feasible (all done, blocked, or every remaining item needs something only
Recep can give, like a key or a decision), **stop without a PR**. Say why in the session's
last message.

A big item may be split: build the first useful slice and leave the rest as a new `todo`
row right below it.

## 3. Build

- Branch: the branch this session was given, else `claude/daily-YYYY-MM-DD-<slug>`.
- Follow `CLAUDE.md` (architecture, i18n in all 6 languages, analytics rules in
  `docs/analytics.md`). Keep the change focused; no drive-by refactors.
- Update `CLAUDE.md` if the feature changes something it describes.
- After opening the PR, push one more commit setting the item to `done (PR #N)` in
  `docs/daily/backlog.md`. It reaches `main` only when Recep merges; until then the open
  `daily-feature` PRs are what tell the next run that the item is taken.

## 4. Test (all must pass before the PR)

Setup in a fresh container:
```bash
curl -sSL https://dot.net/v1/dotnet-install.sh | bash -s -- --channel 10.0 --install-dir ~/.dotnet
export PATH=$HOME/.dotnet:$PATH
cd 2gether-watch/ClientApp && npm ci && npm run check && npm test && cd -
dotnet test 2gether-watch.sln
```
- New logic gets **Vitest unit tests**; backend changes get **xUnit tests**.
- New UI gets a **Playwright e2e test** in `frontend-tests/e2e/` (two browser contexts
  through the real WS relay when it is shared state; read state via `window.room2`).
- The repo pins a Playwright version without a matching browser here: run with a temp
  config inside `frontend-tests/` that adds `launchOptions.executablePath: '/opt/pw-browsers/chromium'`
  and `--trace off`. Run the new spec plus `room.spec.js`; don't commit the temp config.
- If a third-party player (Kick, Dailymotion, Spotify…) can't load headless here, test
  the parsing/adapter with unit tests and say plainly in the PR what was not tested live.

## 5. Screenshots

Take real screenshots of the feature (desktop 1440×900 and phone 390×844, deviceScaleFactor 2,
Turkish UI where text shows) with Playwright against the running app. To show them in the
PR without adding them to `main`:
1. Commit them under `docs/daily/shots/` and push; note the commit SHA.
2. Link them in the PR body as
   `https://github.com/Aerys-cmd/2gether-watch/blob/<sha>/docs/daily/shots/<file>.png?raw=true`.
3. Delete them in the next commit and push. The squash merge leaves no images on `main`;
   the links keep working because they point at the earlier commit.

## 6. Open the PR

- Base `main`, label `daily-feature`, title in the repo's style (`feat(room): …`).
- Body starts with the attribution lines the session context gives, then (in Turkish,
  short): what it does for users, how it was tested (unit / e2e / live, and what wasn't),
  screenshots, and anything Recep must decide.
- Assign `Aerys-cmd`, then request their review (separate calls; best effort).
- Wait for CI (subscribe to PR activity); fix until green. **Never merge**, never skip or
  disable a test.

## Stop conditions (no PR, that's fine)

- Nothing feasible in the backlog.
- An open daily PR needed fixing instead (fix it, then stop).
- 3+ daily PRs waiting for review.
- The build or tests on `main` itself are broken before any change: open no feature PR;
  report it in the session's last message (a fix PR is fine if it's small and obvious).
