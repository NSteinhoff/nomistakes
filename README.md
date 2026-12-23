# Pi extensions

TypeScript sources for pi agent extensions (custom tools) live in `src/`.

## Design Direction

This Pi harness treats an agent as a capable but fallible collaborator, not an
unrestricted shell user.

- **Explicit authority:** Discussion mode blocks restricted tools in the parent
  conversation unless the current user message authorizes implementation.
  Delegation remains allowed. Subagents execute assigned tasks under their own
  authority through dedicated tools. Sensitive paths require confirmation.
- **Narrow capabilities:** Purpose-built tools replace unrestricted shell and Git
  access where structured operations provide safer behavior.
- **Inspectable state:** Turn snapshots, Git inspection, task state, branch
  context, and user decisions remain visible in the session.
- **Evidence before action:** Agents inspect repository state, discover documented
  Make targets, and run project checks before and after changes.
- **Reversible work:** Snapshots support self-review and restore Git-visible
  worktree content without taking ownership of the Git index.
- **Focused delegation:** Specialized subagents isolate reconnaissance, audits,
  verification, issue curation, and commit gates.
- **Bounded scope:** Instructions require concrete evidence, concise reports, and
  the smallest sufficient change.

The goal is disciplined autonomy: automate routine work while preserving user
consent, clear boundaries, recoverability, and reviewable evidence.

## Instruction scope

[`src/guidance.md`](src/guidance.md) defines workflow rules for the main agent.
[`src/guidance.ts`](src/guidance.ts) adds them as named system prompt sections.
Subagents exclude that extension so they can follow their own role instructions
without the main agent’s approval, delegation, and verification rules.
Both load `AGENTS.md`, so keep only shared conventions there.

## Path policy

`src/tools.ts` enforces agent guidance by blocking direct file-tool paths outside
the working directory, except for explicit read-only allowlist entries. It
canonicalizes paths for policy decisions and assumes the filesystem remains
stable between the check and tool execution. This is a guardrail against agent
mistakes, not a sandbox or an adversarial concurrency boundary. Hidden-path
checks apply below the session's working directory, so hidden ancestors do not
require approval for ordinary files. Hidden paths inside the checkout still
require approval unless an explicit exception permits access.

## Experimental codemode

The shared Pi settings leave codemode inactive by default.

If codemode is active, use it to batch independent reads and filter large
results. Keep direct tools visible so draft turns can inspect files and create
patches without scripts.

- Script calls follow the same tool and path checks as direct calls.
  Discussion mode still requires authorization for file edits and still
  permits tools such as `make`. Draft turns block codemode itself.
- Scripts cannot call `ask`, `delegate`, `issues`, `make`, `git_index_track`,
  or `prepare_commit`. The current subagent roles do not receive codemode.
- Scripts can send data to classifier and image providers through the
  session's credentials. These requests bypass the per-tool approval checks
  and can incur charges. Use non-sensitive data for the experiment.
- The transcript records a limited summary of nested calls, not each result.
  Scripts can save data in the session or leave output in temporary files.
  A script failure does not undo actions that already completed.

## Issue sessions

Only the issue curator receives the catalog tool. The main agent and other
roles have no direct or nested access to it. Slash commands retain catalog access.

Use `/issues` to display a compact list of open issues in catalog order without
an agent turn or a session change.

Use `/issue [kind]` to select an open catalog issue. Press Enter to load its
details into the current session. Press Shift+Enter to create an isolated child
session with its details. If a kind is supplied, the selector lists only that
kind. The child copies no conversation history. Neither action starts an agent
turn or changes the catalog.

## Worktree sessions

Use `/worktree` to open a separate checkout in the same TUI. If the current
session contains conversation history, choose **None** for an empty session,
**Summary** to enter a goal and review the generated handoff, or **All** to
copy the active conversation branch. **Summary** requires conversation context
that the model can see. A fresh session skips the selector. The child waits for
a user message. Implementation requires fresh authority.

From the original checkout, use `/resume` and the threaded **All sessions**
view to find worktree sessions under their parent, even if the parent had no
conversation. Only sessions with worktree metadata offer `/worktree-update`.
The command requires access to the parent checkout. `/worktree` is unavailable
inside managed worktrees.

The new checkout starts at a detached snapshot of tracked content and
non-ignored untracked files. The source index stays unchanged. Snapshot symbolic
links follow normal Git worktree behavior. After each agent turn, including an
aborted turn, the session exports a cumulative patch against its initial
snapshot. The patch includes
binary changes and non-ignored new files. It resides in the parent's patch
directory with the originating session ID as its file name. The command adds a
local Git exclude rule for that directory. Each export replaces the file
atomically. If export fails, the previous patch remains and the session reports
that it is stale or absent. Manual edits after a turn enter the patch only after
the next turn. Integrate changes manually. Worktree and session cleanup remains
manual. The patch excludes ignored files, so preserve any required local files
before cleanup.

Use the include manifest for extra local files or directories, such as
dependencies. Declare one relative path per line. Blank lines are allowed.
Patterns, comments, parent traversal, Git metadata, and paths outside the
checkout are invalid. An absent manifest skips extra setup. Missing declared
paths or copy errors stop setup. Copies follow symbolic links only within the
source checkout.

## No deployment, no smoke tests

`stow/pi/.pi/agent/extensions` is a symlink to this directory's `src/`. The `pi`
stow package is already linked into `$HOME`, so the extensions are always in
place. There is no install or build step, ever.

Everything is self-contained: no `package.json`, no node project to manage.

Because `src/` is symlinked into `$HOME` via stow, edits are live the moment
they are saved. pi loads extensions fresh at the start of every session, so a
changed extension takes effect on the next `pi` launch - there is nothing to
install, build, restart, or smoke-test.

Verification for an extension change is therefore just:

    make check

If `make check` passes, the change is done. Do not propose deployment,
installation, or runtime smoke-test steps for these extensions.

## Dependencies

Type-checking and linting need the vendored type stubs:

    make deps

## Checks

    make check   # typecheck and lint
    make fix     # autofix formatting and linting
