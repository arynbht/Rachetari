# Start here

From nothing to a finished run on your own project. About 20 minutes the first time, most
of it waiting.

## 1. Once per machine

You need Node 22 or newer, pnpm, git, the `claude` command signed in, and the `gh` command
signed in (for cards that end as pull requests). In your Rachetari checkout:

```sh
node install.mjs
```

It says what it is doing, and stops with what to do if something is missing. `rachetari --help` should then answer in any folder.

- **With the desktop app**: `node install.mjs --shell`. It downloads Electron too, and
  takes about 600 MB more on disk.
- **To update**: `node install.mjs --update`. It gets the newest version of the branch you
  are on and installs it again. If the checkout has changes of its own it stops and leaves
  them alone.

## 2. Once per project

In the project, start `claude` and type `/setup`. It writes the kit on a branch,
`chore/kit-setup`, commits it and pushes nothing. Read three things in its report:

- **The `check` lines**: the commands every card has to pass. They must pass today. A
  check that already fails holds every card.
- **The branch flow**: cards merge into `develop`, or, with trunk, open pull requests into
  `main`.
- **`riskPaths`** in `rachetari.json`: a card that touches one never merges without you.
  Add your own, such as billing.

Merge that branch into `develop`, and push `develop`.

## 3. Each day

1. Copy `days/DAY.md` (or start a file `days/<date>.md`) and say what you want: Must,
   Should, Could, and what done means.
2. In `claude`: `/plan days/<date>.md`. It answers with a page of cards and its questions.
   Reply `go`, or `go except T-3; T-2: <your answer>`. It commits the cards.
3. Start the run, either way:
   - the shell, on Now: **Start a run**, read the plan, **Start the run**;
   - a terminal in the project: `rachetari run` shows the plan, `rachetari run --go`
     starts it.
4. Leave it. Low-risk cards merge into `develop` after their checks and a review. The
   others open a pull request for you.
5. Come back to what needs you, on Now or with `rachetari status`:
   - **a question**: answer it on Now, then **Resume the run**. In a terminal, write after
     `Answer:` in `.rachetari/questions.md`, then `rachetari run --resume --go`;
   - **a pull request**: read it and merge it yourself, with any of GitHub's merge
     buttons. Until then a new run leaves that card alone;
   - **a held card**: Now says why. If only the push or the pull request failed, fix that
     and resume: nothing is built twice.
6. `rachetari clean` lists the branches and folders that finished work left behind;
   `--go` deletes them.

For one small change without a plan: `rachetari fast "fix the typo in the footer" --go`.

## For the first real day

- Pick two or three small cards, not a big one.
- To see everything before it lands, set `"deliver": "pr"` in `rachetari.json`: every card
  opens a pull request. Take it out when you trust it.
- `"budget": { "cardUsd": 3 }` in `rachetari.json` stops a card that costs more than that.

## When something is in the way

| It says                                         | Do this                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------- |
| `clean-checkout: … uncommitted change(s)`       | Commit or stash them. A run starts from a clean checkout.                 |
| `sets no command for the … check`               | Run `/setup` again, or add the command to `commands` in `rachetari.json`. |
| `free RAM … is under …`                         | Close something, then resume.                                             |
| `run.json says a run is still going or crashed` | `rachetari run --resume --go`, or **Resume the run**.                     |
| `usage limit`                                   | Wait for the limit to reset, then resume. The work is kept.               |
| `no role file for the …`                        | Run `/setup` again.                                                       |
