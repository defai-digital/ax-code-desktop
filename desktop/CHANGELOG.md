# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [7.30.39] - 2026-12-28

### Fixed

- Show the remote control QR code once the phone page is reachable, even if the computer has cached an earlier DNS failure.
- Allow secure WebSockets explicitly for the assigned tunnel and retry a failed upgrade twice before pairing starts.
- Disable phone controls when a stalled connection clears the conversation.

## [7.30.38] - 2026-12-26

### Fixed

- Clear the phone view and reconnect credential as soon as you confirm **End access**, even if you reload immediately.
- Show the outcome of a pending phone request after a reload without saving or resending its text.
- Preserve a new message or answer when a delayed confirmation arrives for an earlier draft with the same wording.

## [7.30.37] - 2026-12-26

### Changed

- Work from the phone without going back to the computer. After you compare the code once, phone messages go straight
  to the conversation, or into its queue while a run is working. **Share session** is now called **Remote control**.
- Answer questions by option or text, allow a tool request once or deny it, and stop a run from the phone. Review the
  displayed action before allowing it. Large edits may show only the path and a notice about the omitted change.
- Show the phone page in the desktop's language, with plain labels instead of "Follow up" and "Request".
- Choose **Ask here before each phone message** to keep reviewing messages on the desktop. It is off by default.

### Fixed

- Keep messages and answers under review until the desktop owner makes a decision. Changing the preference no
  longer sends a waiting request.
- Wait for fresh conversation data before enabling phone actions after reconnecting. Ignore late updates from an
  old connection and correct an uncertain delivery notice when the desktop confirms the outcome.
- Keep remote control for the full hour when the phone is locked or its page reloads, when the desktop window is hidden,
  and when you open another conversation. The computer no longer goes to sleep when idle while a phone is connected.

### Security

- Update the libraries behind diagrams, math and update checks (DOMPurify, es-toolkit, parse5, semver) to releases that
  fix published security advisories. The packaging and test tools move to patched tar, node-gyp, minimatch and ws.

## [7.30.36] - 2026-12-26

### Fixed

- Keep phone drafts tied to the current question. Switching between a follow-up and an answer, or receiving
  another question with the same wording, clears the old draft. Status updates preserve it.
- Clear the shared transcript and draft and close the phone connection when leaving the page, including
  navigation through browser history.

## [7.30.35] - 2026-12-26

### Changed

- Bundle the signed AX Code CLI 7.33.2 for macOS arm64, Windows x64 and Linux x64 and arm64.
- Choose **Share session** from the title bar or sidebar to pair a phone through a temporary Cloudflare Tunnel.
  Desktop prepares the connection automatically and shows a QR code once the phone page is reachable.
  This replaces manual relay configuration. Compare six digits before allowing access and review each phone request.

### Fixed

- Close the tunnel when the phone misses its 45-second reconnect window.
- Keep new phone requests usable when a previous sharing session still has a confirmation in flight.

## [7.30.34] - 2026-12-26

### Added

- Pair a phone with one session through an operator-configured relay. Desktop approval is required for access and each request.
- Read the AX Wiki beside the conversation. The Wiki tab now lists and searches the pages, shows each page with links to the others, and marks it Current, Stale or Unknown from what the runtime could check. Sources open in Files with changed ones first, and "Ask about this page" writes a draft into the composer without sending it. After a refresh, the tab reports how many pages were added, updated or removed. The official viewer stays available as "Open map".
- Keep the sessions you open, from any project, as tabs above the conversation. Tabs keep their order, show each session's status mark, and return after a restart. Closing one leaves the session untouched. Cmd/Ctrl+1 to 9, listed in the shortcuts before but without effect, now open them.

### Changed

- Print the execution mode, sandbox and auto-accept states in the composer instead of showing icons alone. A narrow composer groups them behind one labelled control.
- Show more of the diff in Changes: the worktree, branch and file count share one line with the next action, and the file list opens when an action asks you to confirm it. "Stage reviewed" says how many files it covers.
- Use one name for each place: Changes for the diff (previously also Diff and Review) and Portfolio for the board (previously also Mission Control).
- Keep the workspace navigation on one row, and replace the two arrows in the tools rail with one menu that shows labels or hides the rail.
- Show button labels with their written capitalization instead of forcing lowercase.

### Fixed

- Keep the phone connection alive while session updates arrive continuously.
- Preserve session and worktree destinations across project switches and restore busy sessions after a failed archive.
- Keep newer settings when an earlier save finishes.
- Do not report the sandbox as off before its state has been read.
- Say "1 file" instead of "1 files" in Changes and in the next-steps notice.
- Tell screen readers how many files changed on the Changes tool, and show the exact number in its tooltip.

## [7.30.33] - 2026-12-01

### Changed

- Bundle the signed AX Code CLI 7.31.10 and set the managed AX Engine installer to 8.2.0 on supported Apple Silicon Macs.

### Fixed

- Send follow-up messages, slash commands and shell input to the session's own project, even if the active project changes during the send. Ask the user to reopen the session when its directory cannot be resolved, and keep the unsent text.
- Keep Revert, Edit and rerun, Fork, and Copy visible beneath sent user messages on desktop.

### Security

- Pin the Windows packaging toolchain to cross-spawn 7.1.2 to address Windows command and argument injection advisories.

## [7.30.32] - 2026-11-24

### Changed

- Use the AX Code bracket-and-slash mark in the macOS menu bar. A pulsing dot shows activity and a steady dot shows unread updates.
- Hold the current scroll position while older chat messages load. Show context usage in the composer footer, and put Copy Session ID in the session menu and Changes and Open in Window in the inspector rail.

### Fixed

- Keep the macOS menu bar mark visible if an unread image or animation frame fails to load. Verify both image densities in the packaged app.

## [7.30.31] - 2026-11-24

### Fixed

- Keep updates read for the open session when Windows reports the same directory with different casing or separators. In the sidebar, a hollow diamond identifies finished work with uncommitted changes, and a blue dot identifies unread updates.
- Restore the saved project and directory before opening the first draft, so the draft and Review start in the selected project instead of the home directory.
- Start Quick Dispatch sessions in the background without switching the current view or touching the composer draft. Pick the agent and model the target project would get when opened, check the work mode against that project before creating a worktree, run the project's worktree setup commands, keep the worktree when the session request fails, and open the session only when asked and the same dialog is still open.
- Load the command catalog before a slash-command send takes the directory lock, instead of waiting on that lock until it times out, and read another project's providers without moving the shared directory.
- Stop a new-session send whose draft was retargeted while it waited for the command catalog, and say that the target changed.
- Return mobile Settings history to the Skills pane and skill a detail showed, including after the catalog's Back button, a rename, or reopening Settings. Show the Skills list when a restored skill is gone once the list loads, and open a page reached by Back at its first stage.
- Let a reopened Quick Dispatch dialog start a new dispatch while an earlier one is still running, and give a background dispatch up to 30 minutes for worktree setup before its prompt is dropped.
- Route a slash command sent to another project by that project's own command catalog, and say that a project's models are still loading instead of "Select a model before sending".
- Keep unsaved Files edits when a session in another project or worktree is opened, or when the Files panel closes with them; before, the editor reset to the new project's file and dropped them without asking. They come back into the editor when the file is opened again unchanged on disk. Otherwise a notice above the editor offers to save them to the file they came from, never over a file that changed on disk since, to copy them, or to discard them.
- Announce a blocked goal as "Goal needs you" with an Open action instead of "Run failed", and keep it out of the follow-ups list, since it waits in Needs you. It follows the question notification setting, and the app sends its native notification while the window is in the background. An error after a blocked goal is still announced. Each follow-up in the notification panel now opens its session in its own project and names the project, and only the main window makes these announcements.
- Open the session when a native notification for a finished, failed or blocked run, or for a permission request, is clicked. The click only focused the window, because the session was dropped on the way to the main process.
- Keep a queued message saved, marked as sending, until its send returns, whether it was sent automatically or by hand, so quitting mid-send no longer loses it. A message whose send was not confirmed is never sent again by itself or folded into the next composer send: its chip says it may already be in the chat and offers Send again, and it clears once the delivered message loads.
- Stop a new-session send whose pending worktree was replaced by another while it waited, show the retargeted-draft message in the app's language, and send the same normalized directory in the query or body as in the scoped request header.
- Keep a review comment on its line when that line scrolls out of a long diff and back. A comment whose line was not yet rendered gave up after a few frames and stayed hidden; it now appears whenever Pierre renders the line, is measured again when the line returns, and keeps unsaved text in an open comment box. The diff viewer no longer re-renders on every DOM change of the diff.
- Keep a new-session draft's worktree when it drops out of the branch list. The composer re-pointed such a draft at the project root, so a prompt meant for an isolated worktree could run in the root. The draft now keeps and shows the worktree while branches and worktrees load. Once a successful worktree listing confirms it is gone, it is marked "not found", Send and Enter say so and wait, and the prompt and attachments stay until you choose the project root or another worktree. Deleting that worktree marks it the same way, instead of moving the draft to the root. A failed listing never counts as gone: the worktree list endpoint now answers a failed `git worktree list` with an error instead of an empty list.

### Changed

- In Review, Space on a focused file in the file tree marks it viewed or unviewed, so the default tree rail no longer needs a pointer for that. A diff's file header is no longer one button holding other buttons: expand/collapse, Open in editor and the layout switch are separate, named controls. The layout switch, the failed-diff message and the large-diff notice are translated.
- The new-session draft lists Follow-ups (an unseen failure, finished work left uncommitted) under Needs you, as the projects home does. The since-you-left strip wraps to a second line instead of overflowing, so its state word, Review and Dismiss stay visible beside long change counts; the counts truncate with the full text on hover.
- The new-session draft shows what is still missing on a first run: Add a project, Connect a model provider (which opens Settings on the add-provider form), or Choose a model. The prompt you typed stays in the composer meanwhile. While no model is available, Send is disabled and the composer says why, instead of a toast after you press it. A draft without a project can still be sent; it runs in the current folder as before.
- Recent sessions in Quick Dispatch only open the session. Sending the typed prompt to one is its own Send to this session button, available once there is a prompt, so checking on a session never starts or queues work. An error in a session holds its queued messages until you press Resume queue. Opening the session to read the error no longer releases them, an error in the session you are watching holds them too, and the hold survives a restart.
- Show one Needs-you number on the dock badge, the window title, the titlebar pill and the Needs-you heading: sessions waiting on an approval, a question or a blocked goal, plus browser pages waiting for you. The dock counted requests, so three approvals in one session showed 3 there and 1 on the pill, and a blocked goal never reached it. The Needs-you list puts a session the runtime will soon answer by itself first, then the longest wait. Compact Mission Control keeps the line that says what each agent is doing and drops branch and age instead, and a project row's accessible name includes its status.
- Name each session state with one word everywhere: Needs approval, Has a question, Goal needs you, Working, Standing by, Failed and Changes to review, on the board and its filter, Needs you, the since-you-left strip, the project list and the work summary. Standing by no longer reads as "waiting" in German, French, Spanish, Italian, Korean, Portuguese, Russian, Turkish and Vietnamese, so only a decision is called waiting. A working session is the same colour in the project list as on the board, and one session reads "1 needs you".
- On mobile, open Review, Git, Files and Terminal from one menu in the workspace bar, named after the view it shows, and press Workspace only while the chat is showing; Review used to leave Workspace pressed. The command palette has one Review entry instead of a second "Open Diff View" for the same view.
- Add **All projects** to the session sidebar and the command palette. It opens the project list over the current session, which stays where it was; before, the list showed only on an empty chat or a new-session draft.
- Remove the Mission Control "More than 4 sessions need close attention" chip. It counted working sessions as needing attention; the summary already counts the sessions that need you. At most 4 decision toasts still show at once.

### Security

- Hold the worktree setup commands and project actions found in a repository's legacy `.openchamber/openchamber.json` instead of migrating them as settings. A cloned project could otherwise run shell commands whenever a worktree was created, or behind a header action whose name it chose. Settings > Projects shows each held command in full, with invisible and reordering characters written out, and offers Add and Discard; nothing runs until it is added, and Add saves only the snapshot that was shown. Only notes, todos, plan links and draft starters migrate automatically, and the legacy file is no longer deleted from the repository.

## [7.30.30] - 2026-11-21

### Changed

- Use the AX Code WebAssembly diff engine for large file previews and mark previews that group changes more broadly.
- Bring workspace tools into the inspector and pending decisions into the Needs You inbox. Group related Settings pages under shared navigation entries.
- Default Quick Dispatch to an isolated Git worktree and show pull request checks alongside session review evidence.

### Fixed

- Keep Quick Dispatch in the selected worktree while the composer discovers branches, and stop the send if its draft closes, changes targets, or is replaced.
- Restore the Skills page when mobile history returns to its detail, and open the selected installed skill after leaving the catalog.

## [7.30.29] - 2026-11-19

### Changed

- Updated the embedded terminal to AkiTTY Web 0.6.12 from AkiTTY v1.4.1, using AkiTTY's Rust VT engine compiled to WebAssembly.

### Fixed

- Preserve the current keyboard focus when the embedded terminal opens with autofocus disabled.

## [7.30.28] - 2026-11-18

### Fixed

- Preserve the saved working directory when starting from a fresh browser cache, including literal paths with trailing spaces.

### Changed

- Resolve the home directory and restore preferences after authentication. Importing the directory store no longer starts network requests or writes settings.

## [7.30.27] - 2026-11-18

### Fixed

- Resume chat auto-follow when a long response finishes in Collapsed Activity mode. Readers who scroll or navigate keep their position.
- Preserve existing Desktop settings, project data, Git identities, GitHub accounts and passkeys when their files cannot be read or saved. Report GitHub credential storage failures to the caller.
- Require password-protected sessions to load their saved revocations before accepting traffic.

## [7.30.26] - 2026-11-18

### Fixed

- Preserve literal file, project, and executable paths, including names that end in spaces.
- Keep configuration reloads pending until Electron confirms the replacement runtime. Bound stalled health requests so users can retry.
- Verify the opened file against the current directory entry before reading it, and reject replacements without reading stale content.
- Scope pull request status, session activity, and verification evidence to the selected project and remote.
- Refresh runtime compatibility before opening reports and keep the selected report context during navigation.
- Cancel event-stream reconnect waits promptly and measure incomplete event limits in UTF-8 bytes.

### Changed

- Consolidate renderer and runtime boundaries, and remove retired editors and plugin configuration surfaces from Desktop.

## [7.30.25] - 2026-11-16

### Fixed

- Preserve the reader's chat position when dragging the native scrollbar during automatic following or reading within the bottom spacer.
- Resume following when the reader returns to the end or scrolls downward, while keeping the return-to-latest action available.
- Treat Shift+Space as upward navigation so streaming cannot reclaim the viewport after backward paging.

## [7.30.24] - 2026-11-15

### Changed

- Bundle the signed AX Code 7.30.30 runtime and select the verified AX Engine 8.0.6 release through its official managed installer on Apple Silicon. Explicit installer overrides and configured binaries retain precedence.

### Fixed

- Preserve newer session events while paginated lists are loading and reconnect mounted views when directory stores are replaced.
- Retain WebMCP output schemas across native discovery, catalog identity and display; reject malformed schemas and oversized definitions consistently.
- Refuse project skill paths that escape through symbolic links and preserve unrelated plugin installations during deletion.

## [7.30.23] - 2026-11-14

### Fixed

- Restore only validated Todo cache data without replacing live actions, and bound restored session caches before rendering.
- Flush preference files to disk before replacing them, so a crash cannot leave settings empty or truncated.
- Retry an occupied temporary preference path under a fresh name instead of dropping the save.
- Report the original write failure when closing the temporary preference file also fails.
- Reject preference values without a JSON representation before touching the filesystem.

## [7.30.22] - 2026-11-14

### Fixed

- Refuse occupied temporary files and symbolic links during atomic JSON writes, preserving existing settings and unrelated files.
- Preserve another writer's temporary file if JSON serialization fails; close and clean up this writer's partial file on write errors.

### Changed

- Include shared helper tests in the standard test command and native platform CI, centralize common tooling versions, and improve contributor documentation navigation.

## [7.30.21] - 2026-11-12

### Fixed

- Preserve queued prompt text when saved attachment lists or entries are malformed, while retaining valid serialized attachments.
- Honor utility force-stop requests made before spawn and force-stop stalled processes after shutdown IPC failure.
- Keep unsaved browser pages reachable after a vetoed cleanup of failed native WebMCP initialization.
- Preserve WebMCP completion and cancellation responses when older calls respond before newer native acknowledgements.

### Changed

- Restore stable Electron 45.2.3 for public release after the Electron 46 Alpha evaluation; retain its source fixes and review history.

## [7.30.20] - 2026-11-12

### Added

- Suggest Coder and QA teams by role fit while respecting CLI provider orchestration limits.

### Fixed

- Preserve live queue actions when malformed persisted data contains action names, while restoring validated messages and queue mode.
- Keep queued work modes and catalog overrides bound to the originating request and project, including sends made before a model is selected.
- Reject unsupported Council and Arena sends before creating a session and provide translated work mode controls.

### Changed

- Pin the signed AX Code 7.30.24 runtime so the Anthropic (Claude Code) model list no longer gains a duplicate entry named after the `opus`, `sonnet`, `haiku` or `fable` alias configured in Claude Code.

## [7.30.19] - 2026-11-11

### Added

- Choose an optional Coder and QA model team in the composer, with suggestions based on favorites, recents and provider variety.

### Fixed

- Clear suggestion menus and their Undo history when switching projects so one project's previous team cannot replace another project's matching selection.
- Keep team selection across new chats and apply it only to the originating composer's own send.
- Exit abandoned startup after a cancelled quit so the single-instance lock does not strand later launches, and report successful startup as complete.

## [7.30.18] - 2026-11-10

### Fixed

- Preserve trailing whitespace in absolute filesystem paths so reads, saves, deletes, renames and directory listings operate on the requested entry rather than a trimmed sibling.

## [7.30.17] - 2026-11-10

### Fixed

- Create atomic-save temporary files exclusively and preserve pre-existing files or symlinks on name collisions.

- Save files with long valid filenames, preserve existing permissions across atomic saves, and leave the original intact when metadata or permission restoration fails.
- Preserve literal filenames containing ` => ` or braces in commit history and file diffs, including rename destinations.
- Share overlapping GitHub device sign-in polls and preserve retry tokens when the bounded cache is full.
- Preserve snake_case identifiers and inline code in notification previews, completion summaries and project notes.
- Derive notification project names from Windows paths and directories with trailing separators.

## [7.30.16] - 2026-11-10

### Fixed

- Preserve an exchanged GitHub device-flow token until credentials are saved and account readback completes, so transient local failures can retry without restarting authorization.
- Retry GitHub account lookup with the already issued device-flow token after a temporary provider failure.
- Merge session-folder edits across windows using revision checks and client-side three-way reconciliation.
- Record partially accepted multi-slot scheduled tasks as partial migrations instead of silently skipping accepted slots.
- Return HTTP 400 for refused Git input and preserve real conflict filenames.

### Changed

- Document that local application previews run with the same trust as the local project.

## [7.30.15] - 2026-11-09

### Fixed

- Enforce the text-editor read limit during descriptor reads even when a file grows after its initial size check.

- Keep Git operations to what was requested: no worktree diff through a symlinked folder that leads outside the repository, no hunk patch that renames, copies or opens a second file, no half of an unselected staged rename in a partial commit, and no option-like branch name passed to `git branch -d`.
- Detect the main checkout correctly from a subdirectory instead of reporting it as a linked worktree.
- Validate pull request and issue numbers and the merge method, and return GitHub's 403, 404, 410 and 422 refusals with their status instead of a server error.
- Stop GitHub device sign-in on any status other than pending, instead of polling until the code expires.
- Stop a deleted terminal session's shell on Windows, where the force-kill signal was rejected and the shell kept running.
- Close a message-stream WebSocket that sends a frame larger than 4 KiB instead of buffering up to 100 MiB.
- Leave a project's legacy scheduled tasks for the next start when the runtime's task list cannot be read, instead of creating them again.

## [7.30.14] - 2026-11-09

### Changed

- Refine workspace navigation, project identity, inspector focus, starter suggestions and scheduled-task editing.
- Upgrade to stable Electron 45.2.3 and move large file-diff parsing into a bounded, cancellable worker.

### Fixed

- Return keyboard focus to the preserved conversation when closing an inspector.
- Pass object inputs to the bundled native WebMCP checker instead of double-encoded JSON strings.
- Read skills, discovered icons and worktree diffs through bounded checked handles so file replacement or growth cannot bypass validation.
- Avoid the first Markdown render delay and retain newer session state during delayed updates.
- Harden project file containment, credential storage failures, preview buffering, SSE shutdown and provider quota handling.

## [7.30.12] - 2026-11-02

### Changed

- Pin signed AX Code CLI/TUI runtime 7.30.14 and exact SDK 2.6.67 after their producer publication.

### Fixed

- Encode control characters in project directory headers so valid POSIX directory names containing newlines, tabs, or DEL can pass through HTTP without request errors or corrupted paths.
- Percent-encode the project directory header in the renderer and decode it in the Desktop server, so agents, commands, MCP, plugin, snippet and scheduled-task settings load for projects whose path contains CJK or other non-Latin-1 characters (previously the request threw before it was sent) and Latin-1 paths no longer arrive garbled.

## [7.30.11] - 2026-11-01

### Changed

- Show whether the resolved AX Engine downloads models natively or through the Python helper on the Local Models page, from the runtime's `nativeDownloads` field when it is present.

### Fixed

- Preserve newer session titles and metadata when delayed creation or update events are replayed, and count sessions first seen through an update.
- Restore menu and project hand-offs after in-page navigation.
- Preserve busy progress metadata and reject prompt-file symlinks that escape the configuration directory.

- Let Prewarm start a downloaded pinned-revision model that the runtime reports as `verification-required`, instead of showing it as Unavailable with Prewarm disabled; the runtime verifies the model's capabilities when it starts.

## [7.30.3] - 2026-10-27

### Fixed

- Ignore late Wiki reload failures from a previous project so they cannot exhaust the current project's retry budget.
- Restore AX Trust provider setup and saved management metadata when the runtime catalog is empty.
- Match Git commit lists to comparison statistics, accept discovered JPEG project icons, and persist new projects before icon discovery.
- Refresh existing context tabs' editability, normalize Windows drive-letter identity, and preserve partial update-feed results.
- Classify Wiki viewer export failures without exposing child-process output, and preserve maintenance status ordering.
- Keep repository badges and branch labels for registered projects beyond the bounded Git working set, including projects evicted while their status read was in flight, without restoring the evicted working set.
- Drop a removed project's or worktree's retained Git summary even when it had already left the working set.
- Retry the Wiki graph reload for a revision whose silent reload failed instead of showing the previous graph until the next revision.
- Wait for every Wiki viewer's export cleanup at shutdown when one cleanup fails.

## [7.30.2] - 2026-10-26

- Keep the bounded launch-animation overlay decoding while its host gains visibility; preserve reduced-motion and teardown behavior.

### Fixed

- Bound retained background conversation content and Git/snippets project snapshots while preserving viewed history, running work, pending approvals and active loads.
- Release dependent pagination, prefetch and routing caches together, and reject late responses after eviction or disposal.
- Keep snippet lists scoped to the selected project when returning to an in-flight load, including failed requests.
- Preserve other projects' fresh snippet snapshots when one oversized list is displayed, and clear loading state when a project is removed.
- Preserve replacement-store retention subscriptions when registry observers recreate a directory during disposal.

### Changed

- Bundle signed AX Code CLI/TUI runtime 7.30.1 and exact SDK 2.6.53 after their producer publication.
- Report the enforced session-cache limit and aggregate retention diagnostics in the Debug Panel.

## [7.30.1] - 2026-10-26

### Fixed

- Preserve command-owned embedded browser state when a background pool snapshot temporarily omits the native view.
- Defer stale-view cleanup until the active command finishes, including commands started while a poll is pending.

## [7.30.0] - 2026-10-26

### Fixed

- Keep embedded browser content visible when controls expand in compact windows.
- Share Windows directory aliases across message caches, disposal and snapshot routing cleanup.
- Preserve UNC share and drive roots during stored plan path containment checks.
- Retry transient Windows atomic settings replacement failures without removing the valid snapshot.
- Ignore the Electron development app entry when resolving requested projects.
- Preserve registered project labels across native page projections and stabilize native browser journey observations.

### Changed

- Bundle signed AX Code runtime 7.30.0 and exact GitHub Packages SDK 2.6.52.

## [7.29.2] - 2026-10-25

### Changed

- Bundle signed AX Code runtime 7.29.4 and exact GitHub Packages SDK 2.6.51.

### Fixed

- Keep session polling and prefetch reads within the owning project directory when switching projects.
- Cancel stale prefetch timers and drain the current directory's queue after older requests finish or fail.
- Recheck selected-session ownership when project or worktree metadata arrives and after directory transitions settle.

## [7.29.1] - 2026-10-25

### Changed

- Bundle signed AX Code runtime 7.29.3 and exact GitHub Packages SDK 2.6.50.
- Add a project-wide Archive all action with explicit confirmation and complete session ownership coverage.

### Fixed

- Keep overlapping settings saves from consuming or resetting each other's retry budget.
- Retry transient settings transport failures and retain renderer warnings and errors in the main log.

## [7.28.0] - 2026-10-20

### Changed

- Ship the integrated Desktop supervision, settings, renderer security and runtime-owned worktree improvements with
  signed AX Code runtime 7.28.0 and exact GitHub Packages SDK 2.6.41.

### Fixed

- Report a failed MCP inventory refresh after deletion as partial success, so the settings sidebar warns that its
  current list could not be refreshed instead of presenting an unconditional success.
- Keep MCP settings, runtime actions and deletion guards on the active project's configuration directory when a
  worktree session is selected.
- Persist explicitly cleared agent prompts and descriptions, command descriptions, and skill instructions.
- Prevent a completed skill save from clearing another project's draft or replacing its editing baseline.
- Mask OAuth client secrets in the MCP settings form.

## [7.27.4] - 2026-10-20

### Changed

- Bundle the signed AX Code runtime 7.28.0 and SDK 2.6.41 from GitHub Packages.
- Create and remove worktrees through the AX Code runtime. Desktop no longer runs `git worktree add` itself; a branch
  you keep on removal stays, and an explicit request to delete the local branch still deletes it.
- Pin the renderer sandbox, allow only hashed inline scripts in the packaged app, and drop `unsafe-eval` for app pages.
- Validate desktop command arguments from a typed contract.

### Added

- Open Mission Control in its own window from its header or the command palette.
- Group multi-run lanes by runtime session metadata, so renamed lanes stay together.
- Set the document direction from the active locale; code, diffs, terminals and paths stay left to right.

### Fixed

- Stop loading terminal fonts from a CDN that the content security policy always blocked.

## [7.27.0] - 2026-10-17

### Changed

- Bundle the signed AX Code runtime 7.27.0 and exact public JSR SDK 2.6.29, including upstream snapshot undo, repository-query caching and asynchronous TLS certificate-loading fixes.
- Hash the bundled runtime asynchronously, probe its version without blocking Electron, and overlap login-shell environment capture with window startup while preserving the runtime integrity gate.
- Remove unused Rust experiments, benchmark adapters, scripts and dependencies.

### Fixed

- Stop idle scroll shadows from scheduling animation frames indefinitely.
- Reattach scroll and content observers when a scroll-shadow container changes its element type.
- Report hidden shadows when disabled and restore visibility notifications when re-enabled.
- Clear stale shadow attributes when switching between vertical and horizontal scrolling.

## [Unreleased]

### Added

- Settings → Sessions shows the `ax-code` CLI/TUI your terminal runs, which app updates never touch, beside
  the runtime AX Code Desktop runs itself. It reports the installed and latest version and any other
  installs on PATH, and "Update" asks that CLI to upgrade itself through the installer it came from
  (curl or Homebrew), then confirms the new version. A notification offers the same update. CLIs older
  than 7.19.5, unknown install methods and a Homebrew CLI that Desktop is running get the command to run
  in a terminal instead.
- Settings → Models shows which AX Engine AX Code uses: its version and whether it came from a custom
  path, your PATH, AX Code's own install or a legacy bundle, with the runtime's warnings, such as a PATH
  copy older than the version AX Code pins. Desktop does not update a PATH or custom copy and says where
  to update it. The existing Install, still offered only when no engine is found, can now be cancelled.
  With an AX Code runtime that reports `pinnedVersion` and `updateAvailable` (AX Code ADR-200), an engine
  AX Code installed, or a legacy bundled one, that is older than the pin gets "Update to {version}"; a
  running engine server is stopped first, after a confirmation. Older runtimes show no update button.
- Scheduled tasks live in a "Scheduled" section of the session sidebar instead of a dialog: every
  project's tasks in one queue, running and failing first, then by next run, with the project, schedule
  and time to the next run on each row. Run now and pause are one click away, edit and delete are in the
  row menu, and "+" creates a task in a chosen project. Collapsed, the section still shows how many tasks
  are running or failing and when the next one fires; the display menu hides it.
- Scheduled tasks with several times or weekdays are shown and managed as one task: one row with all its
  times, and pause, delete and edit apply to every part. Editing keeps the parts in step instead of
  changing only the one that was opened.
- Mission Control (Cmd+Shift+H): one board of live sessions across projects with their state, diff size
  and age, a peek that answers requests without opening the session, saved working sets and a soft hint
  when more than four sessions need close attention.
- Needs you: a titlebar counter and popover to allow, deny or answer requests from any project, a sidebar
  Live section, and Cmd+Alt+J to jump to the next session that needs you. Requests are pinned above the
  composer instead of scrolling away.
- Changes, files, git, plan, context and the wiki graph open beside the chat from a right-hand rail, so the
  chat stays visible; a "since you left" strip, Cmd+Alt+Left/Right through recent sessions, Cmd+K
  supervision commands, quick dispatch (Cmd+Alt+K, or an opt-in Alt+Space global shortcut), a compare view
  for multi-run lanes and notifications when a run finishes or fails.
- WebMCP allowlist: review, add and remove the sites a project lets a browser-bridge MCP server use, and
  "always allow on this site" on WebMCP approval prompts.
- Wiki graph: the repository wiki's pages, sources and symbols as an interactive graph with freshness,
  search and an explicit build action.
- Project browser: the agent can read a page's text and controls, click, type, select and wait on the
  page it was granted, for sites that register no WebMCP tools. Every action asks first and passwords are
  never typed. Requires a signed runtime that carries ax-code ADR-198.
- Sign out from the About dialog, which revokes the session on the server instead of only clearing
  it in the interface.
- The tray follows session and approval state, and the dock badge follows unread background work.
- Project browser: the agent can open a page itself (`action=navigate`) instead of asking the user
  to type the address. Requires a signed runtime that carries the matching bridge change.
- Project-first home: a single "Open a folder" action backed by the OS folder picker, with
  clone, typed-path and import one click away, and a project list that shows live session activity
  instead of a decorative status.
- "Browser tools (WebMCP)" now appears beside MCP servers in the Services menu and in Settings → MCP,
  sharing one status model with the project browser; the browser pane gained a localized toolbar,
  status strip, explanation and actionable errors.
- `Cmd/Ctrl+O` opens a folder as a project from anywhere in the app.
- A labeled `WebMCP` header button, a `WebMCP` chip beside the sandbox toggle in the composer (where
  the AX Code terminal UI keeps its own chip), an "Enable agent access" call to action in the browser
  panel, an empty-pane entry and a command palette item all lead to the project browser. Asking
  for agent access from a session draft starts the session first, so one click is enough.
- Browser-tool permission requests show the website first, then the tool and operation.

### Fixed

- Removing a project directory or a worktree closes its terminal sessions and project-action runs instead of leaking PTYs, and closing a tab that was rebound to another session while closing keeps the new session's tab and PTY.

- A pasted-attachment submit aborts if the session switched while the files were reading, instead of sending the new session's draft to the old one; a network-failed send restores its attachments to the failed session's draft even when it is not on screen.

- A draft prompt is refused when the draft it was written for was replaced while the prompt rendered, a failed session creation no longer overwrites a draft opened in the meantime, and a worktree bootstrap failure restores the composer's text and attachments to the created session.

- Queue sends mint a stable retry id on the first manual dispatch, a failed middle entry returns to its original position, and a corrupt persisted queue payload no longer breaks the store.

- Streamlit project runs pin their working directory, abort cleanly when the session or project changes mid-send, and accept a launch on the default HTTP port.

- Forked sessions keep the source session's permission auto-accept setting instead of falling back to the new-session default.

- Selecting a session from another project resolves its directory from the global session index, so deep links and restored sessions no longer fail with "belongs to a different project directory".

- Permission auto-accept is on by default for new sessions, can be toggled from the new-chat composer before a session exists, and the choice is remembered per session; sessions that already existed stay off unless turned on.

- Bundle signed AX Code runtime 7.26.5 and exact SDK 2.6.27, including upstream MCP cancellation, permission-path and OSV cache fixes.

- Log following preserves whole lines when Linux reuses a rotated file inode, discards unfinished text after truncation, and releases held descriptors on stop.

- Wiki Graph opens the official AX Code reading workspace in an isolated window, using the signed runtime export instead of a duplicate Desktop graph renderer.
- Canonical repository discovery and Git state paths reject metadata symlink escapes; failed file reads no longer inspect unvalidated request paths.
- Windows native qualification now launches the installed graphical app, checks runtime health and first paint, and tests installation paths containing spaces.
- Preview color-scheme change callbacks run only when their effective match changes.

- External preview admission rejects the complete IPv6 link-local range, rather than just addresses beginning with `fe80`.
- Local previews and redirects accept the fully qualified `localhost.` name and normalize it to the same loopback origin, without admitting it as an external target.

- Preview color-scheme listeners registered with `once` are removed before invocation, including when page callbacks throw or dispatch another theme update.
- Removing a preview color-scheme listener detaches its abort handler, so an old AbortSignal cannot remove a replacement registration of the same callback.
- A preview color-scheme callback removed or aborted by an earlier callback is skipped during the same notification.

- Keep Desktop services running when a downloaded update cannot start installing. Native staging errors and synchronous installer failures finish promptly, background check errors after handoff do not falsely end installation monitoring, and concurrent install requests share one attempt. Cleanup runs only on an actual quit, and an ordinary quit is no longer treated as proof of an update install.
- Preserve published message-part snapshots when a mutable PartMap parent is forked and then changed again, including overwrites, deletions and colliding message IDs.

- AX Code Desktop no longer sets `AX_ENGINE_PYTHON` to `~/.ax-engine/venv` on its own, which hid the
  runtime's download environment at `~/.local/share/ax-engine/download-env`. A value you set still
  passes through, and the runtime picks the fallback.
- Scheduled CLI update checks and reopened settings apply the server cache expiry instead of reading
  an old result indefinitely. Cached upgrade progress reads remain non-spawning.
- A stalled CLI status request now respects the polling reachability deadline instead of keeping
  upgrade progress stuck indefinitely.
- CLI upgrade progress resumes after a temporary connection outage, and a failed pre-upgrade check
  no longer starts an installer without confirming that an update is available.
- Opening a session that had only been seen through live events (created or run elsewhere in the same
  project) rendered just the fragment those events had built, with no older history and no way to load it:
  the sync treated the event-built tail as a cached conversation. The store now tracks whether a session's
  messages were ever fetched and loads it on first open.
- The changes tree's auto-expand memory was shared across repositories: the panel is reused when the
  active directory switches, so a top-level folder collapsed in one repo kept the same-named folder (and
  its nested state) collapsed in the next. The memory and the expansion state are now scoped to the
  repository.
- Bootstrapping a project's store asked the runtime about *its own* working directory instead of the
  project: five snapshot calls (path, session status, LSP, VCS, current project) omitted the directory, so
  with several projects open one project's store could inherit another's session states — flipping a
  running session to idle, which let a queued message auto-send while the previous turn was still running.
- A session dragged into a folder of its project's root group but living in a nested, unregistered
  directory was silently pruned from that folder on the next list update: the cleanup keyed membership by
  the session's own directory instead of the group scope the sidebar files it under.
- The git branch dropdown rendered a stray `0` under every branch that was in sync with its upstream (the
  `||` guard evaluated to the number 0, and React renders numbers).
- More labels cut at a fixed length could end with half an emoji — tool rows, queued-message and
  recent-prompt chips, the model picker, the timeline, and the persisted project notes, todos and distilled
  insights. They now share the surrogate-safe cut.
- A streaming reply in the chat you were watching kept flipping to "finished" whenever another project's
  store ticked: the streaming derivation only ever sees the active project's state, and concluded "idle"
  about a session it had simply never heard of. Silence about a session now means "another project's",
  not "finished".
- On Windows, a failed "open in app" launch (the program disappearing between the lookup and the spawn)
  surfaced as an unhandled error event, reached the process-level handler and quit the whole application.
  Detached launches now record the failure instead.
- After the local server crashed and was restarted on a new port, the reloaded window kept talking to the
  dead port: the renderer's API origin is read from the process environment and was only written when a
  window was created. Recovery now refreshes it before reloading, and one helper owns that write.
- Creating terminal sessions concurrently could exceed the terminal session cap: the cap was checked
  before the long awaits (cwd validation, node-pty import, shell startup grace) but only counted once the
  session was registered, so a burst all passed. A slot is now reserved before the first await, on create
  and on a stale-id restart, and released when the attempt ends.
- An MCP server create, update or delete that failed for a client-side reason reported 500 instead of
  404, 409 or 400, so the client could not tell "already exists" or "not found" from a server fault.
  The MCP routes now use the same error mapping as agents, commands and snippets.
- Editing only an agent's permission rules or its disable flag was discarded on the next reload: the
  reload gate's change signature did not include those fields, so the editor kept showing — and
  re-saving — the stale ruleset.
- Archiving a session dropped it from its manual folder. Archive is reversible, so the folder cleanup now
  counts archived sessions as existing (the pin prune already did), and undoing an archive restores the
  session with its folder.
- `.svg`, `.mdx` and `.env` files showed the icon of their language (xml, markdown, bash) instead of their
  own file type: the language check ran before the extension map and made those entries unreachable.
- A title truncated at its length cap could end with half an emoji, which the tray showed as a garbage
  character and a scheduled task stored as corrupted text. Truncation now never cuts a surrogate pair.
- The JSON viewer gave two different nodes the same id when a key contained a path separator (`"a.b"` or
  `"a[1]"`), so collapsing one row also collapsed the other. Separators inside keys are now escaped.
- Scheduled tasks keep firing in projects you have not opened after the AX Code runtime restarts
  (settings change or health-check recovery). Desktop now re-wakes every project's scheduler after a
  restart and wakes newly added projects, instead of only once at launch.
- Deleting a custom skill could delete any folder on the machine. The delete API accepted a name
  containing path segments (`../`), so a crafted request reached outside the skills directories and
  removed whatever it pointed at. Every skill route now validates the name the same way agent and
  command names are validated.
- Answering one permission request no longer silences the notifications for other requests that were
  waiting in the same window.
- WebSocket upgrades to unknown paths are answered and closed instead of being left open forever.
- Unsaved edits on an MCP server are no longer wiped when the server list reloads in the background
  (deleting another server, opening the header Services menu, or saving).
- Renaming a custom command keeps its scope instead of turning a project command into a global one.
- Inline comments keep working after switching to another session of the same project; a pending
  comment box or selection no longer blocks new comment input.
- The Edit menu's Select All label is translated from its own key, so English reads "Select All" again
  and other languages no longer borrow the wording of the skills catalog.
- The file-type icon sprite shipped stale: the Cloudflare folder glyphs were missing from the sprite
  and its id list. Both are regenerated, and the generator now has a `--check` mode guarded by a test.
- The packaged app's terminal could not start at all: its Content Security Policy blocked
  WebAssembly compilation, so the ghostty-vt renderer failed with a CSP error. The packaged
  policy now permits WebAssembly only (`wasm-unsafe-eval`, not script `eval`).
- Plan autosave no longer strands the last edit when it arrives as the previous save drain finishes.
- Successive history navigations retain the newest route, including a return from settings to chat.
- Session retention rechecks the current selection after loading and between actions, protecting a
  session opened while cleanup is running.
- Failed retention batches remain eligible for retry instead of recording a successful daily cooldown.
- Attaching a screenshot to a preview annotation could hang forever when the window was covered or an
  image, font or asset inside the page stalled; every step now times out and the annotation is sent
  without the screenshot instead.
- The update progress bar no longer jumps backwards when the updater silently restarts a failed
  differential download as a full download.
- Reloading the main window from the menu (Reload Webview or View → Reload) no longer drops work
  handed off mid-reload: "Open in main app" from a mini-chat, folders opened from Finder, and tray
  session shortcuts are queued until the reloaded window is listening again.
- A native browser (WebMCP) tool call can no longer run while a page read, click or wait is still in
  flight; it is rejected like every other concurrent operation.
- Handing a session back to the main window no longer throws when the window cannot be recreated; the
  mini-chat keeps its draft instead.
- Plan edits are no longer lost when the plan view closes or switches to another plan within a blink
  of the last keystroke; the pending autosave is flushed first.
- Collapsing a top-level folder in the Changes tree view now sticks instead of popping back open on
  the next status update.
- The diff viewer no longer spins a per-frame retry loop while its renderer is unavailable.
- A commit whose files failed to load no longer claims to have no files for the rest of the session;
  collapsing and re-expanding it retries.
- Creating or renaming a branch no longer logs an unhandled error after the failure toast.
- Session auto-cleanup can no longer run twice at the same time and double-delete sessions.
- The AGENTS.md indicator now notices when the file is created after the first check, instead of
  remembering a stale "missing" forever.
- The tray subtitle shows the current git branch again, and branch switches update it immediately.
- Navigating away while the app is still applying a browser back/forward no longer desynchronizes the
  address bar from the open session.

- The macOS tray menu never updated after launch: the preload bridge rejected the
  `desktop_tray_update` channel, so the tray kept stale session and approval state.
- The project browser no longer leaks an invisible orphan view when two panes open in the
  same window at once, and quitting no longer stalls for up to 20 seconds when the runtime
  is slow to acknowledge a browser disconnect. Agent-driven navigation now follows the
  runtime's own URL rule (https anywhere, http only on loopback) instead of the wider
  user-navigation gate, matching the upstream bridge contract.
- Restarting the managed runtime during startup could leave the server tracking a dead
  process while the live replacement was orphaned; the process handle is now published as
  part of the start itself.
- Queued messages that auto-send for a session in a project other than the active one put
  their optimistic bubble and busy state into the wrong project's store; they now target
  the session's own store.
- Loading older chat history while a reply is streaming no longer makes the viewport jump:
  the scroll snapshot is consumed only by the commit that actually prepends history.
- Resending a failed message that mentions files with `@path` attached the mentioned files
  twice, because the rollback restored both the mention text and the derived attachments.
- Creating or updating agents and commands from the UI dropped fields the runtime supports
  (agent mode/model/temperature/topP/system prompt, command template), so edits silently
  reverted them.
- Worktree detection and the OpenChamber config import failed against the desktop web
  server: both called `/api/api/...` (double prefix), so every worktree lookup answered 404.
- Terminal sessions hit an "already at capacity" error after restarting a stale session at
  the cap, because the restart path bypassed the session limit.
- The repository scanner treated top-level folders whose name starts with `..` (for example
  `..data`) as outside the project and skipped them.
- Failed message loads were treated as empty pages, leaving a session stuck as a skeleton;
  SDK error responses now surface as errors so warmup 5xx responses retry.
- Updating a skill could write outside the known skill directories; the target must now be
  a skill discoverable from the project.
- Agent, command and skill create/update/delete endpoints returned 500 for client
  mistakes; they now answer 400/404/409 as appropriate.
- Connecting or disconnecting a provider could be overwritten by an older in-flight
  provider load, bringing back the pre-auth empty list; stale loads are discarded now.
- Exporting a session revoked its download URL before the browser started the download, so
  the file could arrive empty.
- The terminal viewport redrew garbled content after its scrollback was trimmed, pinned
  archived sessions lost their pin, new terminal tabs could reuse a number already in use,
  and the issue/PR pickers could leave their spinner running after a failed load.
- Git remotes stopped being detected after a remote was added or removed, because the
  existence cache never expired; it is now invalidated on mutation and bounded in size.
- Chat no longer treats the browser's own scroll clamping as a user scrolling up, which
  used to detach the auto-follow while a reply streamed.

- The sidebar lists a session under the most specific project that contains its directory, the
  same owner the projects home, the needs-you queue and the session switcher use. It used to match
  only the exact project folder, so a session started in a subfolder (for example a repository
  under an added `~/code`) was counted on the home but missing from the sidebar.
- The add-project folder browser no longer disables a folder that is already a project, so its
  subfolders can be reached and added (for example repositories under an added `~/code`).
- Routes and surfaces that were reachable before signing in now require the UI session: the bare
  proxy mounts (`/global`, `/graph`, `/dre-graph`, `/run-report`), `/api/system/info`,
  `/api/system/free-port` and the startup/crash diagnostics. `/health` stays public but unauthenticated
  callers only get a status and timestamp.
- A failed request now answers with a stable message instead of the exception text and stack, which
  leaked absolute paths to signed-in callers.
- A document served through an external preview is sandboxed without same-origin, so a proxied page
  can no longer use the interface's session.
- Restarting the server inside the same process left the previous shutdown flag, cleanup timer and
  preview sweeper behind; they are reset now.
- Auto-accept follows the most specific session setting, so turning a child session off is no longer
  overridden by its parent, and a dropped sync is retried instead of leaving the server's suppression
  state inconsistent.
- Only one directory context runs at a time, SDK requests and permission replies have deadlines, and
  the permission card no longer stays disabled when a request fails.
- Enabling agent access in the project browser now pauses any connected Chrome-bridge MCP server
  (`webmcp`) for the project and reconnects it when access ends, so the agent uses the embedded
  browser instead of launching Chrome.
- The permission card shows the runtime's "Allow once (Ns)" countdown for asks that will auto-reply
  in unattended runs, matching the terminal UI.
- Browsing folders in the add-project dialog, and reading files through the desktop web server,
  returned nothing: the core file adapter sent absolute paths, but the runtime resolves `path`
  relative to the scoped directory. Paths are now translated before the request.

### Changed

- The bundled AX Code runtime pin moves to the signed v7.26.4 and the JSR SDK pin to 2.6.26, the first
  releases with lifecycle hook inspection (`GET /hooks`, `hook.completed`), the permission request risk class
  and MCP form elicitation. Artifact sizes and SHA-256 digests were recomputed from the downloaded release
  assets after their minisign signatures verified against the committed public key; the digests also match
  the release's trusted comments.
- The bundled AX Code runtime pin moves to the signed v7.26.0 and the JSR SDK pin to 2.6.22. Artifact
  sizes and SHA-256 digests were recomputed from the downloaded release assets after their minisign
  signatures verified against the committed public key; the digests also match the release's trusted
  comments.
- The bundled AX Code runtime pin moves to the signed v7.25.8, the first release that carries the
  `desktop_webmcp` `navigate` action.
- Reloading a session's messages uses the directory recorded on the session, which stops the server
  answering 409 for sessions listed under another directory.
- Draft starters can be reordered from the keyboard: Alt (Option on macOS) with the arrow keys
  moves the focused starter within its group, and the new position is announced. Enter and Space
  still run the starter. Screen readers get these instructions instead of the drag library's
  Space-to-lift text, which this list never supported.
- The add-project browser recognizes Git repositories. Repository folders show a repository icon;
  a parent folder holding several repositories offers "Add all"; a folder inside a repository
  offers to add that repository instead. Dismissed hints are remembered, and the "Add all" hint
  returns only when a new repository appears.
- The desktop new-session home is top-anchored instead of a centered hero: a short "New session"
  title with the AGENTS.md status on the same row, the composer, then sessions that need a person
  (ranked: blocked on a permission or question, then errors, then uncommitted work; three rows
  with "Show all"), starters as a two-column grid that follows the column width, and the project
  list, all in one scroll container. The projects home shows the same queue as its own section.
- Long-run is the third choice in the execution mode menu, after Manual and Auto and a separator,
  instead of the only item in a "More" menu; the "More" button is gone. Manual uses a raised hand
  and pending permissions a warning shield, so neither shares a glyph.
- Permission auto-accept moved into the composer's run controls. Off is a plain shield at full
  strength (it no longer looks disabled without a session); on is a checked shield in the warning
  color on a warning background. Its tooltip says it applies to this session and approves every
  request, while Auto approves only safe tools.
- Layout: the sidebar leads with a labeled New session button that shows the effective shortcut;
  the sidebar footer is a brand row (the `</>` mark and the product name open About, with theme,
  shortcuts and settings on the right); the header's terminal, split, WebMCP and right sidebar
  toggles share one frame; the composer frames its run controls (work mode, execution mode,
  sandbox) and sends with a filled brand-teal button. The composer uses a new `--radius-2xl`
  token that follows the corner radius setting.
- Header toggles show "on" as the brand color on a selected background. The WebMCP toggle now
  reflects whether the browser panel is open and closes it on a second click; its dot still
  shows agent access.
- AX glyphs replace generic icons for product concepts: the Agent work mode, Auto execution, the
  WebMCP browser tools, the `</>` mark, and one pull request family where open, draft and closed
  differ only in the right branch. They are drawn on Phosphor's grid at its bold stroke width.
- The default theme's primary color is the brand teal from the app icon instead of Radix green,
  so actions and focus no longer share a color with success states. Syntax colors that were
  already teal (types, classes) move to coral to keep code from looking selected.
- The default fonts are Inter and JetBrains Mono, bundled with the app and with Traditional
  Chinese fallbacks. A stored IBM Plex value from before this change is read as the old default
  and moves once; IBM Plex stays selectable and bundled, and choosing it again is kept.
- CSS identifiers that carried the `oc-` prefix now use `ax-`.
- The composer no longer repeats the WebMCP control and the context-window percentage, since the
  window header already shows both. Surfaces without that header, such as the embedded session
  chat, still show context usage in the composer.
- The work mode chip shows the active mode in its color again (Agent green, Council blue, Arena
  purple), and the execution mode button turns blue on a selected background while Auto or
  long-run is on. A gray control read as "off".
- The interface icons now come from Phosphor Icons (bold weight) instead of Remix Icon. Every icon
  name maps to a glyph in one table, the sprite generator fails when a name has no glyph, and a test
  fails when the committed sprite drifts from the table.
- The bundled AX Code runtime pin moves to the signed v7.25.7 and the SDK pin to 2.6.17, the newest
  published producer versions.
- The bundled AX Code runtime pin moves to the signed v7.25.1, the first release that accepts the
  desktop browser provider (`desktop.webmcp.v1`), so agent access in the project browser works.
- The add-project dialog leads with "Choose folder…" and keeps the in-app path browser and clone
  mode as secondary paths.

## [7.24.5] - Candidate

### Added

- Prepare the independent Desktop release target and add read-only release readiness checks.
- Include the consolidated native WebMCP browser, launch/quit animations, and Markdown/localization work.

### Fixed

- Use stable Electron 44.7.0 and current native rebuild tooling.
- Keep Desktop versions independent of the separately signed AX Code runtime pin.
- Download pinned runtime assets from the official public mirror with unchanged hash/signature verification.
- Correct ASAR directory classification, Linux sandbox setup, and independent workspace release commands.

This candidate is not an official release. Signed shadow, update/rollback, and cutover gates remain required.

## [7.10.2] - 2026-09-02

### Changed

- Accept two false-positive lifecycle findings.

### Fixed

- Fix packaged Desktop config and network regressions.

## [7.10.1] - 2026-08-30

### Fixed

- Fix TUI stringWidth emoji ranges to match the native OpenTUI renderer.
- Fix unvalidated release tag reaching the published Homebrew formula.
- Fix the same GitHub Actions script-injection pattern in install-matrix-smoke.yml.
- Fix GitHub Actions script injection via inlined workflow_dispatch input.
- Fix crash on corrupted coverage baseline and a dormant prefix bug in CI scripts.
- Fix build-node-tui.ts hardcoding the "latest" update channel.

## [7.10.0] - 2026-08-30

### Added

- Add regression test for ACP fork/resume mode restoration.

### Fixed

- Fix three path-traversal/arbitrary-write vulnerabilities in the desktop web API.
- Fix login rate-limit bypass from a lock that released before its own critical section.
- Fix arbitrary recursive directory deletion in the worktree-removal API.
- Fix ClawdHub skill install failing on Linux when tmp and target differ in filesystem.
- Fix scheduled-task pause failures dropping a created task's retry tracking.
- Fix wrong file paths in @-mention autocomplete after a workspace switch.
- Fix crash on malformed well-known response and hardcoded version in CLI.
- Fix stale deferred-bootstrap responses reverting store after a workspace switch.
- Fix stale sessionID in TUI session route context after switching sessions.
- Fix seven correctness bugs in the desktop chat components.
- Fix stale-directory race in AxCodeService.sendMessage/sendCommand.
- Fix stale-response races across a project/directory switch in settings sections.
- Fix stale-response races and a stuck spinner in the git views.
- Fix uncaught exception on malformed PTY replay frame in SDK WebSocket bridge.
- Fix ACP fork/resume silently dropping the session's actual agent mode.
- Fix misleading "AGENTS.md already exists" log printed on a fresh init.
- Fix stack-overflow crash in aspect-ratio GCD on non-finite/invalid dimensions.
- Fix cross-session error leakage and a session-entry leak in the SDK.
- Fix duplicate reply/reject racing on the same question requestID.
- Fix Bun.\$ shim re-running commands on repeated Promise consumption.
- Fix MCP prompts bypassing command-override precedence.
- Fix headless JSONL event sink crashing the whole process on a write error.
- Fix extmark desync on non-ASCII paste placeholder text.
- Fix out-of-order terminal-palette resolution setting a stale theme mode.
- Fix out-of-order provider-refresh responses clobbering fresher data.
- Fix cross-workspace runtime state leak from out-of-order sync responses.
- Fix undo/rollback/export targeting the wrong session after a mid-flight switch.
- Fix bug-report URL always appending a truncation marker.
- Fix stale margin persisting on tool rows after the state that caused it changes.
- Fix ax-code run falsely rejecting equivalent --output-file/--output-last-message paths.
- Fix GitHub Action crashing with TypeError instead of reporting real errors.
- Fix QA failure detection misclassifying mixed-signal test output as passing.
- Fix throwing plugin hook crashing the caller instead of being isolated.
- Fix workflow phase/run stuck in "running" forever on mixed terminal states.
- Fix prior-reporting-chain-context gate falsely blocking valid reentry approvals.
- Fix double HTML-escaping of validation commands in DRE verdict panel.
- Fix signed-archive linkage gate always passing when signedArchiveID is null.
- Fix log retention potentially deleting newest logs instead of oldest.

## [7.9.16] - 2026-08-30

### Added

- Add regression tests for the atomic-write, fingerprint, and $-pattern fixes.

### Changed

- Apply Prettier formatting to a previous fix's test file.
- Apply Prettier formatting to two previous fixes.
- Apply Prettier formatting to two previous fixes.
- Clamp negative durations in audit report formatting.

### Fixed

- Fix unused queued auto-send variable.
- Fix streaming-text throttle reinstating stale text within the same commit.
- Fix leaked pending-scroll-request promise and missing hook dependency.
- Fix chat send targeting the wrong session and cross-session composer clobber.
- Fix multi-file patch splitting on any "---"-prefixed body line.
- Fix diff-hunk parsing: wrong line numbers and content bleeding across files.
- Fix deeply-nested sessions failing to render and folder-membership invariant.
- Fix stale connection-error banner surviving a terminal session switch.
- Fix stale commit draft and remote data surviving a directory switch.
- Fix stale staged-diff cache surviving a directory switch.
- Fix FilesView save clobbering a different file's content after a fast switch.
- Fix dangling defaultGitIdentityId reference after deleting the default profile.
- Fix concurrent git-mutating commands racing across expanded commit rows.
- Fix unsaved skill edits clobbered by an unrelated global config reload.
- Fix cross-project AX_CODE_SMART_LLM leak into complexity-classification gating.
- Fix protected-section restore corrupting content with $-patterns.
- Fix wiki pages not regenerating when config/generator/model changes.
- Fix writeWikiCards not using atomic writes like every other wiki write path.
- Fix spurious observation supersession when act() rejects a stale target.
- Fix terminal close/restart tearing down transport before server confirms.
- Fix unreachable Files-tab shortcut colliding with search-mode default.
- Fix worktree validation/canonicalization hitting the wrong origin in Electron.
- Fix spurious re-renders from reference-equality check on session.permission.
- Fix unbounded file-content cache growth when protected paths outnumber cache.
- Fix persisted "restore last session" pointer wiped for archived sessions.
- Fix sorted-invariant break and stale-directory closure in session actions.
- Fix session.deleted event routing reading a nonexistent payload field.
- Fix bootstrap/reconnect question-permission resync clobbering fresher SSE state.
- Fix ax-engine download toast tracker only polling one project's jobs.
- Fix ReferenceError crash in plugin publish script's stale-tarball cleanup.
- Fix disk hydration wiping a session folder created during startup.
- Fix new/updated session disappearing when a background reload fails.
- Fix create_symbol refactor edits losing file attribution.
- Fix wrong intermediate symbol in cross-file root-cause chain.
- Fix path-prefix collision misclassifying external LSP tool installs.
- Fix LSP incremental-sync out-of-bounds range on newline-less EOF edits.
- Fix orphaned ax-code subprocess when shutdown races initial bootstrap.
- Fix same TTL cache directory-leak in skills/commands, plus missing cache invalidation on mutation.
- Fix TTL cache serving wrong project directory's plugins/MCP config.
- Fix two color-math bugs in theme CSS generation.
- Fix worktree integration silently discarding uncommitted work.
- Fix agent-mention routing picking wrong "first" mention.
- Fix double-decoded diff-file path in route parsing.
- Fix stranded queued-message auto-send when a session's drain is held.
- Fix panic-crash in diff indentation-matching on multi-byte indentation.
- Fix cross-project AX_CODE_AUTONOMOUS leak into Super-Long availability.
- Fix GET /global/event crashing on every real client connection.
- Fix Mistral-only overflow guard being skipped when providerID is unknown.
- Fix ax-engine download subprocess inheriting unsanitized parent env.
- Fix CLI-bridge subprocess tree leak on abort/timeout.
- Fix two stale-prompt bugs: autonomous-toggle cache and plan-switch reminder.
- Fix missing-provider errors being misclassified as generic init failures.
- Fix orphaned CLI provider subprocess on early stdin/stdout setup failure.
- Fix browser_evaluate always crashing on 2+ element arguments.
- Fix git-config hooksPath protection bypass via leading global flags.
- Fix task-queue claimForExecution not stamping executorOwner on running rows.
- Fix autonomy budget precedence: profile presets wrongly beat session/caps overrides.
- Fix lost write atomicity in processor-impl when session sharding is on.
- Fix stale tool-error guidance surviving a success on the paired tool name.
- Fix OTLP session export using export-time instead of recorded event timestamps.
- Fix cross-project data corruption and lost atomicity in shard context.
- Fix code-intelligence prefix-boundary and extensioned-import bugs.
- Fix snapshot add/diff scoping to session directory instead of the git worktree.
- Fix two config precedence bugs allowing lower-trust sources to override protections.
- Fix risk scorer missing Go/Rust/Deno/Swift/.NET test failures.
- Fix lost transaction atomicity when Database.transaction is nested in use().
- Fix zombie subprocess on local MCP server connect failure.
- Fix computer_watch overwriting the last real observation with an unchanged stub.
- Fix residual subagent row width-budget under-count.
- Fix subagent status panel width truncation and spinner prefix regressions.

## [7.9.15] - 2026-08-30

### Added

- Add goal indicator chip to the session sidebar.

### Changed

- Make the subagent status panel noticeable and width-aware.
- Show footer progress while subagents run in child sessions.
- Sanitize bundled Desktop runtime symlinks.
- Refresh baseline line anchors for v7.9.14.

### Fixed

- Fix lost TUI upgrade notifications on cross-directory sessions.
- Fix desktop auto-update resolving CLI releases instead of desktop ones.
- Fix ctrl+c exiting TUI on parts-only prompt draft.
- Fix stale provider generation label for in-flight init.
- Fix bundled Desktop runtime packaging.
- Fix Desktop release asset staging.

## [7.9.14] - 2026-08-30

### Added

- Add visible placeholder for tool attachments dropped by stripMedia.
- Add unified desktop supervision FSM for process recovery.

### Changed

- Default ax-code run to concise tool output behind an opt-in --full flag.
- Harden desktop state convergence against review findings.
- Converge desktop connection state on a transport-owned store.
- Converge desktop config domains onto their stores/ homes.
- Retire the global sessions mutation-maintained contract.
- Feed the global sessions store from the unified event stream.
- Delete near-dead global sync state copies.
- Enforce desktop store boundaries structurally.
- Converge desktop scheduled tasks onto the runtime scheduler.
- Harden main-process runtime supervision against review findings.
- Mark patch-part files no file-writing tool claimed as external.
- Resume after tool-calling backstop wrap-ups instead of completing.
- Make main-process runtime supervision the desktop default.
- Let Electron main supervise the ax-code runtime behind a flag.
- Harden desktop API routing auth boundary and restart semantics.
- Resolve bash preflight paths against a preceding top-level cd.
- Coalesce cumulative reasoning snapshots, annotate DSML markup in text.
- Mirror the API prefix routing in the Vite dev server.
- Route packaged renderer API calls by longest-prefix to the runtime.
- Make Electron main the sole desktop settings.json writer.
- Move desktop runtime auth password ownership to Electron main.

### Fixed

- Fix desktop boundary violation in router coverage test.

## [7.9.13] - 2026-08-29

### Added

- Add per-agent streamIdleTimeoutMs override.

### Changed

- Add knip config and hoist @clack/prompts to static imports.
- Bundle and pin the ax-code runtime in the desktop installer.

### Fixed

- Warn CLI agents about one-shot background task lifecycle.
- Suppress footer Finished while subagents are active.

## [7.9.12] - 2026-08-29

### Changed

- Unify desktop event transport behind one client.

### Fixed

- Fix session task queue handling.

## [7.9.11] - 2026-08-29

### Changed

- Extract shared useSidebarResize hook from sidebar components.
- Cut re-render and re-highlight costs in chat rendering.
- Remove dead desktop UI components, hooks, and stores.
- Keep Error fields out of the JSON log's {} black hole.
- Stop classifying a mid-turn cancel as a consecutive provider error.

### Fixed

- Fix runaway model streams.
- Fix optimistic send status rollback and shadow-map leak.
- Fix goal plan writer killed mid-submission by miscalibrated timeout.

## [7.9.10] - 2026-08-29

### Fixed

- Fix apply_patch overwrite guard and bash wrapper/curl -O scan gaps.
- Fix eight confirmed bugs from DeepSeek/MiniMax bug hunt.

## [7.9.9] - 2026-08-28

### Changed

- Keep TUI model selection scoped to the current session.
- Keep routed model selections scoped to TUI sessions.

### Fixed

- Fix TUI model picks leaking across sessions and reverting on revisit.

## [7.9.8] - 2026-08-28

### Fixed

- Fix MiniMax-M2 think-tag folding and family path false-positives.
- Fix remaining family templates for Muse and DeepSeek.
- Fix Kimi prompt language conflict and official short-id matching.
- Fix MiniMax Anthropic thinking and system-message template handling.

## [7.9.7] - 2026-08-28

### Changed

- Harden MCP connect reliability and tool result handling.

### Fixed

- Fix overflow, lock, MCP OAuth, and path-approval closed loops.

## [7.9.6] - 2026-08-28

### Added

- Add Qwen 3.8 Flash to Alibaba Token Plan catalogs.

### Fixed

- Fix council unknown-provider resolution for disabled native SKUs.

## [7.9.5] - 2026-08-28

### Changed

- Follow TUI --model pins to a connected same-SKU provider.
- Keep restart recovery from failing queue tasks owned by a live peer backend.
- Collapse embedded newlines in goal plan contract fields.
- Fix provider table gaps, mcp discover flag, and stale examples.

## [7.9.4] - 2026-08-28

### Changed

- Ignore empty MiniMax tool wrappers in the completion gate.

### Fixed

- Fix truncated tool call completion detection.
- Fix completion gate tool wrapper detection.

## [7.9.3] - 2026-08-27

### Changed

- Do not forward upstream SSE subscription acks to desktop clients.
- Make event streams resumable across disconnects.

## [7.9.2] - 2026-08-27

### Changed

- Publish the goal-plan digest before the plan file.
- Ignore shell-prefixed ordinary EPERM failures.
- Write a fail-closed goal contract before autonomous implementation starts.

### Fixed

- Fix explicit model routing and nested runs.
- Fix goal contract persistence edge cases.

## [7.9.1] - 2026-08-27

### Changed

- Do not treat ordinary kill EPERM as an OS-sandbox denial.
- Pass wiki maxOutputTokens and keep a saved custom API key on reconnect.

## [7.9.0] - 2026-08-27

### Changed

- Follow remaining recent, guardian, and ACP model pins to a connected SKU.
- Resolve command and wiki model pins with the shared fallback.
- Resolve planner_architect_model like every other pin.
- Desktop: update the provider that already serves an endpoint and add Refresh models.
- Reuse an existing custom provider for the same endpoint and migrate stale model preferences.
- Follow small_model across providers and keep non-chat lanes out of ensembles.
- Send a bounded output limit on every auxiliary AI SDK call.
- Refresh self-scan baseline for the custom API placeholder URL.

## [7.8.12] - 2026-08-27

### Added

- Add in-place model refresh for managed custom API providers.

### Changed

- Resolve agent pins consistently across routing, aux calls, and the TUI.
- Follow a pinned model to the connected provider serving the same SKU.
- Fall back when a pinned model's provider is disabled.
- Filter disabled providers from the session sidebar.
- Parse nested limit and capabilities from custom API /models rows.
- Replace the sticky compaction banner with an auto-dismiss toast.

### Fixed

- Fix compaction fallback test and warn on unavailable subtask pins.
- Fix custom API catalog limits and non-chat model lanes.
- Fix custom API gateways for OneAPI-style URL, token, and context limits.

## [7.8.11] - 2026-08-26

### Fixed

- Fix sandboxed preload crash blocking renderer first paint.

### Fixed

- Stop importing Node path into the sandboxed Desktop preload so startup paint diagnostics still record.

## [7.8.10] - 2026-08-26

### Fixed

- Fix packaged renderer scripts broken by Chromium argv switches.

### Fixed

- Keep Chromium renderer argv free of API-origin switches so packaged module scripts still run on app://.

## [7.8.9] - 2026-08-26

### Changed

- Stop rewriting packaged renderer HTML on app protocol.

### Fixed

- Serve packaged renderer HTML unchanged so Vite module scripts still execute on app://.

## [7.8.8] - 2026-08-26

### Fixed

- Fix packaged renderer module scripts after API origin injection.

### Fixed

- Keep the packaged renderer charset meta first so module scripts still execute after injecting the loopback API origin.

## [7.8.7] - 2026-08-26

### Fixed

- Fix packaged Desktop UI session check over app protocol.

### Fixed

- Fix packaged Desktop failing UI session verification over `app://ax-code` by proxying `/auth` and API paths to the local server.

## [7.8.6] - 2026-08-26

### Added

- Add managed custom API providers.

### Changed

- Avoid shadowing Homebrew CLI installs.
- Strangle Desktop file reads onto core and serve packaged renderer over app://.

### Fixed

- Fix packaged Desktop startup over the app protocol and preserve startup smoke diagnostics.

## [7.8.5] - 2026-08-25

### Changed

- Clarify autonomous run limits and progress.
- Prevent rollback paths from escaping worktree.
- Update vulnerable Rust dependencies.

### Fixed

- Fix autonomous line cap treating binary copies as text.

## [7.8.4] - 2026-08-25

### Fixed

- Fix Desktop rollback preview fixture.
- Fix rollback boundary and snapshot recovery.
- Fix rollback across delegated sessions.

## [7.8.3] - 2026-08-24

### Changed

- Stabilize OpenAPI schema key order for SDK generation.
- Document Homebrew tap trust requirement.
- Clarify macOS install options.
- Make background result delivery idempotent.
- Pin the current session input under the subagent rail.
- Unwrap global events in SDK IPC transport.
- Normalize non-standard provider overflow errors.

### Fixed

- Fix computer_watch polls invalidating snapshot element ids.
- Fix pinned-input wrap dropping a word that already fits.
- Fix Bash installer startup file selection.
- Fix stream delta coalescer dropping text on out-of-order offsets.
- Fix curl installer version lookup on minified GitHub JSON.

## [7.8.2] - 2026-08-24

### Changed

- Stop using turn-cumulative token totals where per-step usage is meant.

### Fixed

- Fix queued-message drain stranding after abort/hold.

## [7.8.1] - 2026-08-24

### Changed

- Invalidate coalesced auth reads after credential writes.
- Make Desktop UI build wait for generated SDK types.
- Speed CI with pnpm cache, cancel-in-progress, and Desktop split.
- Treat --rerun-on-fail as last-run-wins.
- Drop V8 coverage from the required deterministic CI job.
- Persist per-agent model overrides across TUI restarts.
- Skip V8 coverage on GitHub Actions unless AX_TEST_COVERAGE=1.
- Overlap deterministic shards when coverage is off.

### Fixed

- Fix prompt-cache token waste by separating stable/dynamic system blocks.

## [7.8.0] - 2026-08-24

### Changed

- Stop tracking .internal files in the public repository.

### Fixed

- Fix CLI version resolution, sandbox toggle, and wait/move routing.
- Fix TUI spinner dist drift and self-scan lifecycle finding.
- Fix list tool only skipping top-level noise directories.
- Fix session pagination ties, question reply race, and global SSE control frames.
- Fix TUI subagent rail hiding a follow-up queue row behind a completed tool part.
- Fix winget shared release tag, resign prompt, and release-notes JSON merge.
- Fix superseded workflow children keeping their session alive after cancel.
- Fix TaskQueue.stop clobbering a terminal status settled during the interrupt.
- Fix upgrade route dropping prerelease targets via semver.coerce.
- Fix desktop manual update check gated by auto-update flag.

## [7.7.9] - 2026-08-22

### Added

- Harness parity phase 2 — bash_input, background-task control tools, sandbox-denial escalation.
- Harness parity phase 1 — context_status, batch concurrency classes, compaction fallback, claude-code hook decoder, guardian hardening.
- RuleId and audit-scope labeling on scanner outputs.
- Lifecycle state machines, incremental equivalence, plan rigor.
- Capture and enforce envelope freshness on authoritative citation.
- Envelope provenance fields + freshness classifier with stable IDs.
- Modularize compiler into injectable core with neutral evidence contracts.
- Attach browser\_\* tools to a real browser via browser.cdpUrl.

### Changed

- Commit in-flight parallel-session work ahead of v7.7.9.
- Regenerate contract from committed source.
- Refresh models snapshot.
- Track completed ax-code-reason stabilization PRD.
- Narrow plan/embedding repositories + injected env concerns.
- Update repository-policy allowlist count for tracked PRDs.
- Track completed ax-code-intel stabilization PRD.
- Regenerate after envelope schema extension.
- Style(ax-code-reason): prettier formatting for freshness test.
- Close internal export seams with public log facades.
- Refactor(packages)!: replace wildcard exports with explicit subpath maps.
- Add gate tests for purity, injected build, fingerprint, UTF-8, and locking.
- Drop prd/planning references after relocation to .internal.
- Relocate PRDs and planning/audit working trees to .internal.
- Complete tool integrity acceptance audit.
- Ci: bump google/osv-scanner-action/osv-scanner-action.

### Fixed

- Harness parity follow-ups from MiniMax-M3/GLM-5.3 adversarial review.
- Correct porcelain parsing in shadow-worktree precheck and orphan branch cleanup.
- Restore test scripts and vitest to extracted packages.
- Key tool cache by agent policy.
- Harden tool execution integrity.
- Drop the fake userControlled field from security findings.
- Harden refactor apply path and drop dead engine code.

## [7.7.8] - 2026-08-21

### Fixed

- Make migration locking crash-safe.
- Serialize schema migrations across concurrent processes.

## [7.7.7] - 2026-08-21

### Added

- Harden scheduled-task engine with run history and safe concurrency.
- Configurable reasoning scale and per-member timeout overrides.

### Changed

- Restore the exact safety-contract wording in the README.
- Assert the auth lock poll keeps its timer referenced.
- Seed the scoped cache key and enable the LSP cache flag.
- Distinguish integration from derivation in provenance.
- Reposition README and docs around execution evidence.
- Remove deprecated legacy entry point.
- Rename ax-codeintel/ax-codereason to ax-code-intel/ax-code-reason.
- Drop dead createOpencode aliases from v1 internals.
- Note OpenCode provenance in verbatim-derived files.
- Correct action usage path in README.
- Extract src/debug-engine into reusable @ax-code/ax-codereason package.
- Remove opencode leftovers and harden contracts.
- Clean opencode leftovers and harden contracts.
- Extract src/lsp into reusable @ax-code/ax-codeintel package.
- Remove dead opencode leftovers and add package tests.
- Keep package publishable ahead of planned extraction.
- Mark package private and add path-containment tests.
- Add v7.7.6 CLI/TUI release notes.
- Move pure bash/search unit tests into deterministic CI.

### Fixed

- Harden protocol handling and package gates.
- Share one file-watcher subscriber and refresh self-scan baseline.
- Keep sleep timers referenced so awaited lock polls settle.
- Correct LSP cache key scoping and sync capability negotiation.
- Complete AxCodeClient codegen migration.
- Regenerate client class under the AxCodeClient name.
- Lazy shard rollout flag, abortable service tasks, and reason log routing.
- Harden extracted engine integration.
- Cover extracted engine tables in drizzle schema glob.
- Correct workflow run-row transition, coalesce timestamp, and once-skip zombie.
- Harden release metadata derivation.
- Harden terminal teardown with stdin drain and protocol-first reset.
- Drop unreleased workspace importers from lockfile.
- Correct bash-flake root cause record and relax ax-engine readiness races.
- Preserve stack and cause in formatTuiLogError.
- Deflake LSP client handshake and tighten test groups.

## [7.7.6] - 2026-08-20

### Added

- Move home mode chips into prompt footer.
- Waitfor tool, lifecycle hook events, fan-out gate fix (ADR-057).

### Changed

- Ci: allow approved TUI architecture records.
- Remove retired hostname references.
- Consolidate AX-owned renderer package.
- Remove dead Babel strip helper after devDeps migration.
- Move Babel transform deps to devDependencies.
- Reproducible build + typecheck, fix display width.

### Fixed

- Harden terminal input and VS Code workflows.
- Stabilize Kimi headless runs.
- Harden standalone runtime packaging.
- Prefer MiniMax Token Plan aux models.
- Restore package contracts and harden checks.
- Fix set-name width regression and native handle leak.
- Filter kimi-k2.7-code, qwen3.6-plus, qwen3.7-max from Alibaba Token Plan.
- Rename MiniMax Token Plan entries to match documented convention.
- Scan vue/svelte by default and report CLI scan failures cleanly.

## [7.7.5] - 2026-08-20

### Added

- Show mode chips on the start screen.

### Fixed

- Harden provider loading and native scans.
- Pin runtime SDK installs and harden council fan-out.

## [7.7.4] - 2026-08-20

### Fixed

- Harden release-critical edge cases.
- Harden scheduled tasks against stringified params and edge cases.
- Reconcile streamed text deltas against snapshots.
- Surface provider fallback as a transcript notice (#394).
- Survive canary failure and guard non-TTY login (#392, #393).
- Scan project root when no source dir is detected (#404).
- Validate run model before creating the session (#405).
- Skip sessions without model context in ax-code context (#402).
- Require confirmation or --force for session delete/prune (#403).
- Annotate doctor native flags when addon is missing (#401).
- Readable errors and non-zero exits for command failures (#398, #399, #400).

## [7.7.3] - 2026-08-19

### Fixed

- Correct small-model routing and catalogs.
- Prevent doctor health false positives.
- Persist isolation and settings through JSONC comments.
- Simplify stale tool footer status.

## [7.7.2] - 2026-08-19

### Added

- Catalog family filters, dialog polish, and install fixes.
- Shard-aware session/project lifecycle cleanup (Phase 2 slice 5).
- Shard task_queue, scheduled_task, workflow tables (Phase 2 slice 4).
- Shard todo + session_goal, close message routing gaps (Phase 2 slice 3).
- Shard the replay event log with allSince fan-out (Phase 2 slice 2).
- Route message/part tables to per-project shards (Phase 2 slice 1).
- Per-project shard foundation (Phase 2 slice 0).

### Changed

- Add multi-model routing best practices.
- Add example multi-model setup for DeepSeek V4 Pro + Qwen3.8 Max.

### Fixed

- Drop MiniMax Token Plan SKUs older than M2.7.
- Resolve SDK package entry before import().
- Harden SQLite writes for concurrent agent workloads.

## [7.7.1] - 2026-08-19

### Added

- MiniMax Token Plan rename, Z.AI general API, GLM-4.7-Flash free SKU.
- Symbol relevance signals, DRE auto-notes, warm-up hints.
- Generate GitHub release notes from changelog sections.
- Add symbol-anchored cross-session notes.
- Ship Scout WebFetch path and /verified-fix command.
- Add backend reliability skills and verified-fix workflow.

### Fixed

- Bound warmup signal accumulator.
- Tool-calling backstop resets streak and fires at the cap (#390).
- Survive SQLITE_BUSY on bootstrap project persist (#391).
- Strip inherited AX*CODE*\* host-session flags before the suite runs.
- Measure footer context gauge against the compaction budget.

## [7.7.0] - 2026-08-19

Scout subagent, an optional risk guardian, a usage-focused dashboard, and safer autonomous mode.

### Added

- Improve CLI provider alias resolution and model ranking.
- Add a scout subagent plus backend verification skills.
- Add a dedicated guardian model with fail-closed tests.
- Add an opt-in semantic pre-approval guardian for RISK actions.
- Rework the web dashboard around usage, activity, and provider management.
- Add temporary provider disable/enable controls.
- Log server launch parameters and detect relaunch mismatches.

### Changed

- Remove unverified provider capability overrides.
- Lock model-specific context-window policy.
- Document safe upgrade temporary paths.
- Isolate the auto-update flag in release CI.

### Fixed

- Register verified Kimi and DeepSeek capabilities.
- Harden connected CLI model selection and regenerate the scout agent schema.
- Block dangerous git config keys from autonomous writes.
- Harden autonomous mode against self-escalation and config bypass.
- Preserve active sessions when dashboard toggles change.
- Refresh Groq and Zhipu catalogs and align Alibaba / Z.ai plan allowlists.
- Trim compaction history so it fits small model windows.
- Stop crash loops when the terminal dies mid-session.
- Stop in-stream output loops and recover with guidance instead of blind retries.
- Never fall back off local providers after a stream loop.
- Resume signed releases and post-publish jobs from the requested tag.

## [7.6.4] - 2026-08-18

Local models are 6-bit only, Windows can self-upgrade, and upgrade verification is complete.

### Fixed

- Finish upgrade verification and catalog documentation.
- Drop 4-bit packs so the local lineup is 6-bit only.
- Add Windows self-upgrade and post-update verification.

## [7.6.3] - 2026-08-17

Configurable request concurrency and per-model token budgets.

### Fixed

- Make request concurrency configurable.
- Tune per-model context and output token budgets.

## [7.6.2] - 2026-08-17

Status, notifications, progress, and rewind controls, plus Windows/PTY/SQLite hardening. Direct xAI cloud integration is retired.

### Added

- Add status, notifications, progress, and rewind controls.
- Enable the kitty keyboard protocol by default.

### Changed

- Retire the direct xAI cloud integration.

### Fixed

- Harden Windows, PTY, SQLite, and CLI setup.
- Set the process title and ignore tui-backend in the doctor instance check.
- Retry draft release visibility.

## [7.6.1] - 2026-08-17

Legacy-terminal newline handling, resumable signed releases, and OpenTUI Node fallbacks.

### Fixed

- Let Ctrl+J insert a newline instead of submitting in legacy terminals.
- Make signed release publication resumable after transient GitHub API failures.
- Restore valid Node.js fallback modules for Bun-only OpenTUI entrypoints.
- Make unexecutable tool-text recovery budget consecutive.
- Report the actual coverage runtime and merge sharded coverage reports.
- Preserve harmless merge interrupts.
- Repair performance-workflow dependencies and execution.
- Resolve repository self-scan regressions.

## [7.6.0] - 2026-08-17

Local AX Engine catalog, background task queue, private GPU providers, and TUI streaming performance.

### Added

- Watch ax-engine downloads — progress chip, completion toasts, submit guard.
- Idle recap — auto post-turn summary banner in TUI.
- Similarity-merge paraphrased council findings into agreement tiers.
- Add ax-code task list, show, cancel, and retry.
- Cascade stop, cap background fan-out, resume after restart.
- Push background subagent results to the parent.
- Spawn background subagents onto TaskQueue.
- Show running subagents on a TaskQueue-backed rail.
- Add dedicated alibaba-pai Ornith 397B-FP8 capability entry.
- Remove npm guard from Ornith thinking control.
- Register local 35B in AX Engine and tighten family detection.
- Vendor native Zig libraries in-repo, drop upstream npm coupling.
- Phase 1–2 ratatui dogfood skeleton (ADR-054 TUI revamp 2).
- Add a shared craft prompt so every model acts as an orchestrator.
- Add Work-session wiring and session-scoped browser snapshots.
- Add AX Work Phase 1 contract, Work agent, and planning docs.
- Add type-first provider connect pickers on Desktop and TUI.
- Add Nebius Token Factory to Private GPU cloud catalogs.
- Add private GPU cloud providers to TUI and Desktop.

### Changed

- Ax-engine: memory-constrained hot-swap, split output flag, durable prefix cache.
- Ax-engine: launch server with the model's declared output budget.
- Tui: show per-message tok/s and cache-hit in assistant footer.
- Keep the system prompt stable for prompt-cache hits.
- Feat(ax-engine)!: six-model AXQuant catalog with TUI download offer.
- Update env forwarding test for retired gemini-cli.
- Feat(provider)!: retire gemini-cli and antigravity-cli providers.
- Harden GLM selectability for no-separator IDs and future vision SKUs.
- Recover pasted tool XML after a forced wrap-up and bind council aliases.
- Rework the tool-only stall breaker around progress, not finish reason.
- Make Ornith thinking control explicitly exclusive with DashScope path.
- Slim shipped vendor tree and extract reviewable patches.
- Persist private GPU models, fix provider type select, and proxy desktop API websockets.
- Perf(tui): coalesce deltas before the RPC boundary; surface backend stream health.
- Remove experimental Ratatui sidecar.
- Perf(tui): paint streaming text as plain text, mount rich renderer once at finalize.
- Perf(tui): keep streaming rows mounted, batch event windows, calm chrome paints.
- Align GPT, Claude, Gemini, and Trinity prompts with craft.
- Remove the Work surface and relocate computer use to ax-work.
- Align Kimi, GLM, Qwen, DeepSeek, and MiniMax with OpenCode.
- Shrink the default slash menu to high-value commands.
- Keep MiniMax PAI thinking out of visible text and session titles.
- Harden ax-engine truncated-turn recovery to stop multi-minute re-pastes.
- Defer ax-engine force-text after large tool results and harden recovery.

### Fixed

- Tolerate first-launch executable scanning.
- Recover credentials and stale model state.
- Stop think-tag metadata from breaking prompt validation.
- Make ax-engine download state visible and stop dead model selections.
- Accept mlx4bit in ax-engine model action schema.
- Raise ax-engine output cap and parse prefilled think blocks.
- Surface silent failures in the UI.
- Bound window loadURL, reap orphan processes, escalate stuck kills.
- Close loopback security gaps, stop silent project loss, retry failed backend starts.
- Unblock deterministic tests hidden behind earlier gates.
- Typecheck task/TUI gates and bump osv-scanner-action.
- Restore main GitHub Actions gates.
- Preserve newlines for plain-text CLI providers.
- Clear busy status after resume joins an active prompt loop.
- Ten correctness fixes from TUI code review.
- Resolve prompt contradictions, enrich thin tool descriptions.
- Make CLI providers honor generateObject responseFormat json.
- Stop cleanly on terminal autonomy caps, exempt generated files.
- Let providers logout remove undecryptable credentials.
- Surface undecryptable credentials, harden council/arena fan-out.
- Make GLM/Qwen family matching separator- and case-insensitive.
- Dedupe model-support capability sources, add MiniMax registry.
- Tighten Ornith family detection.
- Shorten Autonomous labels to Auto.
- Make bash_output wait abort-safe and ignore consumed backlog.
- Wait on bash_output so idle polls cannot burn the tool-only breaker.
- Collapse Qwen 3.x system turns and strip MiniMax empty reasoning.
- Collapse system messages and add 35B/397B family support.
- Type Token Plan Qwen fallback as RawModel via assertion.
- Long-lived SSE subscribe and fail-closed smoke (ADR-054).
- Fix ax-engine force-text trap that kills pure read-only tasks.

## [7.5.1] - 2026-08-11

### Added

- Autonomy: adds `autonomy.budget` configuration for token limits, stall detection, burst control, and a `/limits` command that explains the active budget.

### Changed

- Quality: completes a module-by-module runtime and Desktop audit with reproducible reviewer evidence and focused regression coverage.

### Fixed

- Autonomy: reports specialist step caps honestly and keeps configured token, stall, and burst limits aligned across execution and the TUI.
- Authentication: prevents migration races from overwriting newer credentials, preserves newly-created lock files, and surfaces encryption fallback conditions.
- Desktop: shuts down the backend cleanly after fatal errors, prevents orphaned child processes, and reports terminal cleanup failures that were previously silent.
- Installation: selects the Minisign bootstrap executable for the host CPU, fixing verified installs on Linux ARM64.

## [7.5.0] - 2026-08-11

### Added

- Desktop: adds a Work | Code surface switch, a task-focused Work home, and a project home with pinning, recency, and Codex/Kimi workspace import.
- Providers: adds native DeepSeek and Meta Muse Spark cloud integrations, including setup discovery and reasoning variants.
- Distribution: adds Ubuntu 24.04+ CLI and Desktop releases for amd64 and arm64, with `.deb`, AppImage, and node-bundled archive install paths.

### Changed

- AX Engine: speeds local response-only inference, improves model download progress and recovery, and applies accurate full-agent context-budget checks before selection.
- Security: updates Hono and dependency override floors for current upstream advisories.
- Release: minisigns every downloadable asset, Apple Developer ID-signs and notarizes macOS builds, and Authenticode-signs Windows Desktop installers for x64 and ARM64 as DEFAI Private Limited.

### Fixed

- Sessions: serializes forced part writes, keeps text-only preflight estimates aligned with requests, forces a final response after completed goals, and surfaces recoverable network pauses.
- TUI and tools: preserves model selection during discovery, coalesces high-frequency stream updates, gates thinking state on live activity, and prevents duplicate LSP prewarm work.
- Reliability: hardens local AX Engine tool loops, download parsing, provider invalidation, arena eligibility, CLI stream-idle handling, Desktop endpoint contracts, and release validation.

## [7.4.1] - 2026-07-29

### Added

- Sessions: adds durable scheduled-task execution with restart recovery, catch-up policies, execution deadlines, and visible task outcomes.
- Desktop: adds assistant-message feedback plus edit-and-rerun actions, and exposes workflow-runtime status guidance.

### Fixed

- Reliability: prevents scheduled-task failures from being erased by a fast detached execution race and preserves the scheduler's short-lived caller behavior.
- Providers: refreshes access tokens proactively with single-flight protection for rotating refresh tokens.

## [7.4.0] - 2026-07-27

### Added

- Tools: adds image generation, durable process monitoring, and structured Jupyter notebook editing.
- Skills: adds built-in loop, run, simplify, and verify workflows.
- AX Engine: adds managed and attach connection modes plus model-management APIs.
- TUI: generates the help dialog from the keybinding schema and adds clearer connection-state reporting.

### Changed

- Desktop: extracts chat-input, tool-formatting, file-view, context-panel, and synchronization logic into focused tested modules.
- Performance: scales TUI streaming repaints with document length and loads Desktop file-type icons as a static asset.
- Sessions: moves child-session navigation away from plain arrow keys and caps expanded tool output.

### Fixed

- Reliability: keeps TUI sessions alive across unhandled rejections, surfaces backend death and truncated sessions, and prevents toast storms.
- Desktop: recovers from renderer crashes, reports startup and session-action failures, sanitizes Mermaid SVG, and standardizes loading states.
- Tools: hardens image generation, background process cleanup, monitor polling, and notebook editing against malformed or unsafe input.
- Release: fixes Desktop release finalization and explicitly trusts the shared Homebrew tap during install smoke tests.

## [7.3.0] - 2026-07-26

### Added

- Tools: adds durable background shell execution with output polling and explicit process termination.
- Hooks: adds `UserPromptSubmit`, `PreCompact`, and `SubagentStop` lifecycle events.
- Commands: adds built-in `/commit` and `/pr` workflows while preserving user-defined command overrides.
- Providers: adds Hugging Face and UnoRouter to the default setup experience.

### Changed

- Skills: parses full frontmatter and surfaces declared `allowed-tools` to the runtime.
- AX Engine: raises the minimum supported local-engine version to 6.11.0.
- Distribution: consolidates new Homebrew installs in `defai-digital/tap` while dual-publishing legacy taps for upgrade compatibility.

### Fixed

- Providers: aligns Hugging Face and UnoRouter setup, small-model routing, login handling, and OpenRouter attribution.
- Sessions and storage: improves automatic titles, hook ordering, queue metadata cleanup, and migration-marker parsing.
- Tools: hardens background shell cleanup against process leaks, corrupt output, and orphaned children.
- Release: signs and verifies the Desktop disk image with the Apple Developer ID before notarization, uses the correct Gatekeeper disk-image assessment, and refreshes update metadata after stapling.

## [7.2.0] - 2026-07-25

### Added

- Sessions: adds conversational `/loop` scheduled tasks, super-long run controls, and visible run engagement state.
- Code intelligence: adds the native AX Wiki compiler, tree-sitter syntactic fallback, graph highlights, and OpenWiki interoperability.
- Providers: adds Grok 4.5, provider-aware effort levels, and AX Engine MTP Auto with Direct fallback.
- Distribution: generates CLI and Desktop Winget manifests and presents platform-native install commands in Desktop onboarding.

### Changed

- Release: rotates CLI and Desktop minisign verification to key `CF42FC69BEEF0EA5` and uses the shared `~/signkey/ax.minisign.key` plus `ax.pub` local key layout.
- Runtime: bounds outbound concurrency, coalesces high-frequency writes, and improves SSE backpressure and error observability.
- Desktop: refines navigation, retry behavior, typography, accessibility, and platform-specific deployment guidance.

### Fixed

- Sessions: preserves long-run goal ceilings, prevents repeated truncated-output retries, and hardens pause and convergence behavior.
- Code intelligence: prevents accidental home-directory indexing, purges legacy home graphs, and caps LSP clients with LRU eviction.
- Desktop: fixes reliability issues across the Electron shell, UI state and synchronization, terminals, permissions, and session recovery.
- Providers and TUI: hardens CLI model resolution, stream handling, effort restoration, backend loading, and native FFI pointer lifetimes.
- Security and release: patches dependency advisories and strengthens Minisign, Apple, Windows, Homebrew, and install-matrix verification.

## [7.1.0] - 2026-07-18

### Added

- Providers: adds the Kimi Code CLI membership bridge.
- Desktop: adds a searchable project switcher in the composer.
- TUI: adds the standalone Rust native engine.

### Changed

- AX Engine: exposes the shared local-engine lifecycle in status and doctor output.

### Fixed

- Desktop: preserves session routes during hydration and keeps draft decision state isolated.
- Providers: hardens Kimi CLI stream parsing, configuration resolution, and empty-response handling.
- TUI: hardens native runtime state, provider workflows, model selection, streaming, and terminal rendering.
- Release: refreshes CI and release checks for portable native builds and tracked reports.

## [7.0.1] - 2026-07-14

### Added

- Wiki: adds the semantic repository layer with generation, status, lint, path-safety, cards, and related-link support.

### Changed

- Models: refreshes the bundled provider snapshot used by the CLI and Desktop runtime.
- Release: moves Windows Desktop Authenticode signing to the DEFAI certificate in Azure Key Vault and verifies the certificate thumbprint and RFC 3161 timestamp during packaging.

### Fixed

- Desktop: keeps Arena and Council work-mode routing consistent across the native shell and web server, including Qwen JSON fan-out.
- Providers: restores disconnect and change-key actions after a provider has connected.
- Server: returns validated route errors for malformed requests instead of surfacing internal parsing failures.
- TUI: hardens abort handling, timeout cleanup, and permission-submit latching.
- TUI: preserves the selected Unicode-width method during terminal rendering.
- Self-scan: refreshes repository policy coverage and baseline fingerprints for the current source tree.

## [7.0.0] - 2026-07-13

### Changed

- Desktop: refreshes the signed Desktop release line and aligns the application version with AX Code 7.0.0.
- Work mode: uses the Arena purple treatment consistently in Desktop and the terminal UI.

### Fixed

- Release: runs deterministic CLI tests in bounded sequential shards to avoid memory exhaustion before signed release builds.

## [6.11.4] - 2026-07-12

### Fixed

- Release: bounds deterministic CLI test worker concurrency with a Vitest-supported option.

## [6.11.3] - 2026-07-12

### Fixed

- Release: raises the deterministic CLI test heap limit so signed release builds can complete on GitHub-hosted runners.

### Fixed

- Desktop: prevents the integrated terminal's shared session from being closed during renderer lifecycle races and restores stale terminal tabs as fresh shells.
- Desktop: isolates concurrent terminal transports, deduplicates multi-view and replayed output, and prevents stale action/session events from replacing live PTYs.

## [6.11.2] - 2026-07-12

### Fixed

- Release: increases CI test capacity and strengthens SDK generation, repository policy, and Desktop-boundary verification.

## [6.11.1] - 2026-07-12

### Fixed

- Desktop: stabilizes integrated terminal sessions and multi-view transport.

## [6.11.0] - 2026-07-12

### Added

- Desktop: adds a centered application-icon source and repeatable icon generator for macOS and Windows packaging.
- Desktop: adds session-pulse and shared empty-surface UI components, with workspace-focus coverage.

### Changed

- TUI: coalesces high-frequency text stream deltas to reduce projection and RPC churn while preserving event ordering.

### Fixed

- Security: includes the latest local-only access hardening and regression fixes.

## [6.10.3] - 2026-07-08

### Changed

- **Homebrew**: the Desktop cask is published as `ax-code-desktop` again. The `ax-code` cask token (introduced 2026-06-21) collided with the `ax-code` CLI formula: Homebrew refuses to link a formula while an installed cask shares its token, so CLI formula upgrades removed the `ax-code` command from PATH entirely (#342). Existing installs of the `ax-code` cask migrate to `ax-code-desktop` automatically on their next `brew upgrade` via the tap's `cask_renames.json`.

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.10.2] - 2026-07-08

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.10.1] - 2026-07-07

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.10.0] - 2026-07-07

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.8] - 2026-07-07

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.7] - 2026-07-07

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.6] - 2026-07-07

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.5] - 2026-07-07

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.4] - 2026-07-06

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.3] - 2026-07-06

### Fixed

- CLI: refreshes the current stable release line with accumulated runtime and release workflow fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.2] - 2026-07-06

### Fixed

- CLI: refreshes the current stable release line with runtime and native addon compatibility fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.1] - 2026-07-04

### Fixed

- CLI: stabilizes TUI slash-command autocomplete so typing `/` keeps the menu open while textarea cursor state settles.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.9.0] - 2026-07-04

### Changed

- CLI: enables the ADR-046 Rust native render core by default. The render pipeline (renderer, buffer, text/edit/editor, terminal, plus yoga/audio) routes to the in-house `@ax-code/render` addon, which is byte-parity with the bundled Zig backend across the golden-frame gate; `AX_CODE_NATIVE_RENDER=0` forces the previous library and `AX_CODE_NATIVE_RENDER_SCOPE=yoga` routes only yoga/audio. The addon ships per platform (macOS arm64, Windows x64/arm64).
- Desktop: aligns the app version with the ax-code CLI v6.9.0 release.

## [6.8.5] - 2026-07-01

### Added

- CLI: installs the pinned AX Engine v6.6.0 binary on eligible macOS hosts and documents the `AX_ENGINE_INSTALL_URL` override for managed installs.
- Desktop: lets the Models settings flow trigger the managed AX Engine install path when the bundled engine is missing.

### Changed

- CLI: aligns the AX Engine managed-install trust model with the ad-hoc minisign release artifacts used by the engine release.

### Fixed

- Desktop: reverting the latest user message no longer hides the assistant responses of earlier, non-reverted turns. Client-generated user-message ids now match the server id ordering used by assistant messages.

## [6.8.4] - 2026-07-01

### Added

- CLI: adds `ax-code webui` and a `/webui` TUI command that reuse or start the AX Code Desktop browser UI.
- Desktop: changes the browser web UI preferred port to `3100` and scans upward for the next safe free port instead of using an OS-random fallback.

### Changed

- Desktop: reduces session sync render churn with session-scoped subscriptions and streaming fast paths.

### Added

- Desktop: added a guarded `ax-code-desktop tunnel` Cloudflare quick tunnel MVP for temporary trusted browser access with UI password enforcement.

## [6.8.3] - 2026-06-30

### Changed

- Desktop: moves AX Engine server start/stop controls to the Models settings header and keeps model switching on the provider model picker hot-swap path.
- Desktop: simplifies the Models settings table status labels and reduces row text density.
- Desktop: expands the built-in Skills Catalog sources with additional curated engineering catalogs ordered by popularity.

## [6.8.2] - 2026-06-30

### Fixed

- CLI: republishes the current stable release line with accumulated startup, licensing, and Desktop integration fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: switches Windows Desktop Authenticode packaging to Azure Trusted Signing and refreshes Homebrew formula and cask updates.

## [6.8.1] - 2026-06-30

### Fixed

- CLI: republishes the current stable release line with the supported security-policy table aligned to the 6.8 minor line.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.8.0] - 2026-06-29

### Fixed

- CLI: publishes the current stable release line with accumulated TUI, provider, and local model management fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.7.20] - 2026-06-29

### Fixed

- CLI: publishes the current stable release line with accumulated TUI and provider fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.7.19] - 2026-06-29

### Fixed

- CLI: publishes the current stable release line with accumulated provider, TUI, and Desktop integration fixes.
- Desktop: refreshes signed Desktop release assets from the current monorepo release line.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.7.18] - 2026-06-28

### Fixed

- CLI: publishes the current stable release line with accumulated Desktop reliability fixes.
- Desktop: stabilizes update checks, event stream retries, SSH status refreshes, browser navigation, and open-in-app metadata handling.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.7.17] - 2026-06-28

### Fixed

- CLI: publishes Groq output reservation and Qwen 3.7 capability updates.
- Desktop: hardens host IPC token handling, tray actions, canvas saves, and release minisign tests.
- Release: refreshes signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.7.16] - 2026-06-28

### Fixed

- CLI: excludes Groq OpenAI-compatible models from unsupported reasoning-effort variants.
- CLI: improves tool-only turn convergence with a nudge before hard limits.
- Desktop: republished signed Desktop assets from the current monorepo release line.

## [6.7.15] - 2026-06-28

### Fixed

- CLI: strips provider-specific reasoning content from Groq assistant history before sending OpenAI-compatible requests.
- CLI: publishes Groq Qwen 3.6 27B and GPT-OSS 120B message-shape compatibility fixes.
- Desktop: republished signed Desktop assets from the current monorepo release line.

## [6.7.14] - 2026-06-28

### Fixed

- CLI: published the current GLM 5.x model capability registry updates.
- CLI: hardened Super-Long pacing lock recovery and z.ai wire-shape handling.
- Desktop: republished signed Desktop assets from the current monorepo release line.

## [6.7.13] - 2026-06-28

### Fixed

- CLI: published the current provider setup and supported-provider documentation updates.
- Desktop: republished signed Desktop assets from the current monorepo release line.
- Release: refreshed signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.7.12] - 2026-06-28

### Fixed

- CLI: refreshed provider catalog filtering and TUI command aliases for the current release line.
- Desktop: aligned provider connection UX and remote install defaults with the Node runtime release path.
- Release: republished signed CLI and Desktop assets with Homebrew formula and cask updates.

## [6.7.11] - 2026-06-28

### Fixed

- CLI: hardened TUI event stream connection timeout handling.
- Desktop: hardened tool state finalization and packaged release smoke recovery and timeout parsing.
- Release: refreshed signed Desktop asset publication and Homebrew cask update paths.

## [6.7.10] - 2026-06-28

### Fixed

- TUI: hardened background task, listener, timer, terminal cleanup, and renderable safety paths.
- Desktop: added stricter stability checks for IPC, endpoint contracts, package test scripts, and packaged app smoke coverage.
- Release: refreshed bundled provider model metadata and dependency patch updates.

## [6.7.9] - 2026-06-27

### Fixed

- TUI: improved leader-key feedback, slash-command filtering, permission prompt Enter handling, and deleted-session exit text.
- Desktop: fixed browser address navigation and prevented the terminal dock from opening as a blank unusable panel.
- Windows: switches the CLI launcher to UTF-8 code page before rendering the TUI.

## [6.7.7] - 2026-06-27

### Fixed

- Model picker navigation now skips unavailable memory-blocked models in Desktop.
- Favorite-model shortcuts no longer select unavailable models in Desktop.

## [6.7.6] - 2026-06-25

### Fixed

- Runtime: replaced direct `Bun.*` API usage in shared CLI paths with Node-native compatibility helpers so bundled Node runtime surfaces stay Bun-free.

## [6.7.5] - 2026-06-25

### Fixed

- Prompt: clarified `@` autocomplete grouping for files, resources, and subagents, and hardened subagent instruction generation for malformed permission rulesets.
- Session: restored the `/diff` baseline snapshot so `/diff` reports file changes made during the agent step.
- Providers: hid Grok Cloud API from the default provider connection lists while preserving explicit configuration support.

## [6.7.4] - 2026-06-24

### Fixed

- Release: align the Desktop release with the AX Code 6.7.4 issue-fix build, including minisign-signed GitHub assets and the Homebrew cask refresh.

## [1.4.3] - 2026-06-23

### Fixed

- **Sync**: tool parts no longer revert from a final state (`completed`/`error`) to a stale `pending`/`running` state when `message.part.updated` events arrive out of order. The event-pipeline coalescer now preserves the finalized state, so finished tools stop showing a perpetual spinner. Pairs with the ax-code 6.7.3 server-side guard that breaks read-only tool-calling loops.

## [1.4.0] - 2026-06-20

### Changed

- Release: publish the current desktop line as v1.4.0 from the ax-code monorepo release path.

## [1.3.0] - 2026-06-19

### Changed

- **Infrastructure**: migrated from Bun to Node.js + pnpm for better ecosystem compatibility and native module support. All scripts, CI workflows, and contributor documentation updated. Bun lockfile removed, pnpm workspace and lockfile added.
- **Performance**: optimized startup and shutdown paths to reduce latency. Server shutdown now uses structured lifecycle hooks with configurable timeouts.

### Fixed

- **Sync**: resolved persistent "no assistant response" errors on second+ prompts through multiple fixes:
  - Increased watchdog timeout from 12s to 60s and grace window from 30s to 60s (v1.2.9)
  - Added grace-window re-arm to prevent false errors from transient SSE idle events (v1.2.8)
  - Cancelled stale watchdog timers from previous prompts (v1.2.7)
  - Guarded async recovery against cross-turn clobbering (v1.2.7)
- **Tests**: stubbed WebSocket in event-pipeline tests for vitest/jsdom compatibility. Fixed test runner to use vitest instead of bun test.
- **Electron**: renamed app from "AX Code Desktop" to "AX Code" for consistency. Fixed electron-builder configuration to pass resolved electronVersion.
- **Docker**: kept vendored @ax-code/sdk dist in build context to prevent missing dependencies.
- **Dependencies**: overrode node-gyp to ^11 so native builds work on Python 3.12.

### Added

- **Testing**: added comprehensive vitest configuration with coverage reporting. Migrated all test files from bun test to vitest.

## [1.2.9] - 2026-06-19

### Fixed

- Sync: increased watchdog timeout from 12s to 60s and grace window from 30s to 60s to prevent false "no assistant response" errors on slower models or network conditions. The watchdog now waits longer before fabricating an error, giving the assistant more time to respond. This addresses persistent reports of the error appearing on second+ prompts even after previous fixes.

## [1.2.8] - 2026-06-18

### Fixed

- Sync: the accepted-prompt watchdog no longer fabricates a false "no assistant response" error when an SSE `session.idle` / `session.status:idle` event transiently clobbers busy→idle during the 30s prompt-accepted grace window. The grace window (`wasPromptRecentlyAccepted`) previously only guarded the status-poll/reconnect path (`resolveResyncedSessionStatus`), not the event-reducer's direct status writes. The watchdog's fabrication branch now checks `wasPromptRecentlyAccepted` and re-arms itself to fire again after the grace window expires, so transient grace-window clobbers do not produce false errors while genuinely dead turns (idle + no response after grace expires) are still caught. This fixes the "first prompt works, second prompt fails" pattern in v1.2.7.

## [1.2.7] - 2026-06-18

### Fixed

- Sync: stale accepted-prompt watchdog from a previous prompt no longer fires during the next prompt's turn and clobbers the busy status to idle. The watchdog timer is now cancelled when a new prompt is sent for the same session (`scheduleAcceptedPromptWatchdog` tracks and clears the previous timer via `acceptedPromptWatchdogTimers`). A defense-in-depth guard also prevents the idle-forcing branch from running when a newer user message exists without its own assistant reply. This was the root cause of the "The request was accepted, but no assistant response or error was produced" error appearing on every 2nd+ prompt in v1.2.6.
- Sync: the watchdog's async server-refetch recovery path (`recoverAcceptedPromptFromServer`) no longer clobbers a newer prompt's busy status. The `await` during recovery created a timing window where a new prompt could start; when recovery completed, it found the old prompt's completed response and forced idle based on `isSessionWorking()` alone — without checking whether a newer unanswered user message existed. Extracted `hasNewerUnansweredUserMessage` as a shared guard applied to both the initial-match and recovery branches.

## [1.2.6] - 2026-06-18

- Sync: the session watchdog (12s busy-to-idle timeout) no longer fires on 2nd+ prompts. `markPromptAccepted` now runs synchronously before the async `input.send()` call, closing the ~50-200ms race window where the periodic status poll could clobber the optimistic busy state to idle. Once clobbered, the watchdog's guard treated the existing idle status as a no-op, so it always timed out on every subsequent prompt. A regression test exercises the exact race across 4 consecutive prompts.

## [1.2.5] - 2026-06-18

- Origins (loopback): the request-security same-origin/CSRF check now treats `localhost`, `127.0.0.1`, and `[::1]` as interchangeable loopback addresses, so accessing the app via one when it is bound to another no longer fails the origin check. Host parsing now uses `new URL()` instead of a naive `host.split(':')`, which previously broke on bracketed IPv6 hosts (e.g. `[::1]:3000`).
- Passkeys: `getCurrentRequestOrigin` now derives the WebAuthn relying-party origin via `new URL().origin` (with a safe fallback) for consistent, IPv6-safe origin derivation across registration and authentication.
- Skills catalog (SSH parsing): the server-side `parseSkillRepoSource` and the client-side catalog label guesser now handle bracketed IPv6 SSH hosts (e.g. `git@[2001:db8::1]:group/repo.git`) and nested groups (`group/subgroup/repo`), instead of mis-splitting the host or dropping path segments. The UI label logic was extracted from `AddCatalogDialog` into a testable `catalogSourceLabels` module.
- Plugins: `isExactSemver` now correctly accepts combined pre-release + build metadata (e.g. `1.2.3-beta.1+build.5`) using proper semver character classes, instead of the overly loose previous pattern.

## [1.2.4] - 2026-06-18

- Terminal: when a backpressured SSE client disconnected before its socket drained, cleanup ended the response so the one-shot `drain` listener never fired, leaving the session's shared pty paused indefinitely. Because the pty is shared across all clients of the session and also feeds the output replay buffer, this froze terminal output for every remaining client and any later reconnect. Teardown now tracks whether this client left the pty paused and resumes it, mirroring the close/error/abort-aware drain handling already used by the ax-code SSE proxy.
- Event stream: when a client reconnected with a `Last-Event-ID` whose anchor had been evicted from the replay buffer (instead of merely being behind it), the bridge failed to recover. Both the server-side event-stream bridge and the browser-side event-stream layer now replay the full buffer when the anchor is missing/evicted, restoring a complete view after a gap.
- Sync: resolved reconnect, streaming, and watchdog correctness bugs in the UI sync layer.
- Electron: handle the reveal-path and open-file-in-app IPC messages; normalize fetched app-icon payloads before rendering; detect packaged Windows Terminal installs (in addition to portable) when resolving the default terminal.
- Build/tooling: TypeScript path aliases are now baseUrl-free; the desktop smoke workflow defaults to the current repo; the release smoke step honors the no-bundle flag; the About dialog's upstream link now points at the correct repo.

## [1.2.3] - 2026-06-17

- Server (critical): the dedicated `/api/session/:id/prompt_async` and `/command` proxy handlers now forward the real request body verbatim instead of `JSON.stringify(req.body ?? {})`. The `/api/session/*` routes intentionally bypass `express.json()` so the generic streaming proxy can forward raw bodies, which left `req.body` undefined and caused the handler to send `{}` to ax-code — no model, no parts — producing an opaque `InvalidRequestError` (400) for **every** prompt. The handler now reads the raw stream and forwards it as-is, parsing locally only to recover the message/command id for dedup. This was the root cause behind the prompt-send 400s that the earlier client-side model-guard work could not fix.
- Client: `sendMessage` now guards against an empty/undefined `providerID` or `modelID` and throws a clear, actionable error before sending, protecting every caller (assistant-fork, new-worktree, GitHub-issue, multi-run-fusion) — not just the ChatInput path. On a terminal non-OK response it also logs the rejected payload shape (provider/model/agent/variant + summarized parts) for diagnosis.
- Client: the stale-model error message now detects the real backend envelope (`details.resource === 'providerModel'` / "Provider model not found") instead of a `ProviderModelNotFoundError` name the backend never emits.
- Client: `sendMessage` now drops a file part `id` unless it is a valid `prt_` part id and regenerates a non-`msg`-prefixed message id when needed, since either bad prefix makes the backend reject the whole prompt with the same opaque 400.

## [1.2.2] - 2026-06-17

- Client: `sendMessage` now parses structured backend error bodies and maps `ProviderModelNotFoundError` (returned by `prompt_async` when the provider/model pair is stale) to a clear "The selected model is no longer available" message instead of surfacing the raw 400 JSON. Fixes #40.
- Client: `sendMessage` now omits the `agent` and `variant` fields from the prompt payload when they are unset, instead of serializing them as `null`. The AX Code backend rejects `null` for these fields with `InvalidRequestError` (400). The payload now uses conditional spread matching the `sendCommand` pattern.
- Client: removed dead `readFile`/`listFiles` methods that were never called and used `POST` against `GET`-only `/api/fs/read` and `/api/fs/list` endpoints. The actual implementations in `RuntimeAPIs` (`packages/web/src/api/files.ts`) are unaffected and use the correct verbs.
- Electron: support/help links now point at the AX Code monorepo (`defai-digital/ax-code`) rather than a separate desktop source repo.

## [1.2.1] - 2026-06-17

- Security: the `/api/fs/reveal` endpoint (reveal in Finder / Explorer) now resolves the requested path through the shared `resolveWorkspaceOrApprovedPathFromContext` authorization helper, rejecting paths outside the project workspace and the user's approved directories with HTTP 400. Previously it called `path.resolve()` directly, which allowed arbitrary filesystem paths to be opened in the host file explorer. This closes the last authorization gap among the filesystem endpoints, which otherwise already enforced workspace/approved-directory containment.

## [1.2.0] - 2026-06-17

- Release: minor version bump. No application changes since 1.1.9.

## [1.1.9] - 2026-06-17

- Provider: centralized provider fetch logic into a shared `providerApi` module with retry, parsing, and three read functions; refactored ProvidersPage and ProvidersSidebar to use it. Added SDK base URL normalization to prevent stale `/api/config` suffixes from breaking provider endpoints. Added proxy compatibility rewrite counters for diagnostic visibility.
- Desktop: prevented data loss in `moveDirectoryContents` and removed stale `useEffect` dependencies.

## [1.1.8] - 2026-06-16

- Proxy: the SSE forwarder (`/api/event`, `/api/global/event`) now signals `restarting: true` on its 503 when the AX Code upstream is unreachable, matching the established transient-unreachability contract from the generic API proxy error handler and the readiness gate. Previously it emitted a bare 503 (no `restarting`), which could dead-end EventSource clients instead of letting them reconnect/poll until ax-code recovers.

## [1.1.7] - 2026-06-16

- Tooling: ported the hardened minisign signer feature set from ax-engine_v5 into `scripts/minisign-artifacts.sh` and `scripts/minisign-keygen.sh`, while keeping the desktop-specific release key (`5B7AB63CD6D674BE`). The signing script now supports `--public-key-string` (verify with a raw key string, no `.pub` file), `--signature-dir`, `--keychain-service`/`--keychain-account` flags, `--pinned-public-key` override, and verify-with-string-or-file, with robust passphrase resolution (env > macOS Keychain > prompt), up-front path validation for accurate dry-runs, and a pinned-key fail-closed check. This is release tooling only; it does not change the shipped app or how released artifacts verify.

## [1.1.6] - 2026-06-16

- CI: enabled automatic release-asset signing in GitHub Actions by configuring the `AX_CODE_DESKTOP_MINISIGN_SECRET_KEY_B64` and `AX_CODE_DESKTOP_MINISIGN_PASSWORD` secrets and pinning the new desktop minisign public key in the verify workflows. Releases cut from this point forward are signed in CI directly, and the Homebrew cask is bumped automatically — no manual recovery signing or cask edit required.

## [1.1.5] - 2026-06-16

- Release: rotated the AX Code Desktop minisign release-signing key to a desktop-specific keypair (public key id `5B7AB63CD6D674BE`). The pinned public key in the signing script, verify workflows, README, and docs, plus the pinning tests, now reference the new key. Releases before this change were signed with the previous shared key (`8138FAD32CAD95BA`).

## [1.1.4] - 2026-06-16

- Security: hardened the desktop IPC origin guard, session IDs, and HTTP headers.
- Proxy: report `restarting` state when the AX Code upstream is unreachable so the UI surfaces the reconnect attempt instead of an opaque failure.
- UI: corrected a "below" typo in the multirun fork prompt template.

## [1.1.3] - 2026-06-14

- UI: fixed the first-run and cold-start provider load path so setup no longer dead-ends while provider configuration is still loading.
- CI: retried dependency installs to absorb transient GitHub tarball download failures during the main verification workflow.

## [1.1.2] - 2026-06-14

- Desktop: fixed Electron desktop update detection so the local desktop shell uses the native updater instead of the web update path.
- Desktop: normalized OS open-project paths before matching existing projects, preventing duplicate handling for equivalent dropped folder paths.

## [1.1.1] - 2026-06-14

- Desktop: added macOS and Windows OS shell handling so dropping a folder onto AX Code Desktop can add or activate that project.
- UI: fixed first-run provider loading and improved project knowledge detection for AGENTS.md files.
- Tests: kept the Electron open-path coverage compatible with the repository's Bun/Vitest test runner split.

## [1.1.0] - 2026-06-14

- Desktop: made the Electron shell the default desktop runtime and removed the legacy Tauri shell.
- Desktop: added VS Code-style zoom controls to the Electron View menu.
- UI: added the AutomatosX theme defaults and aligned add-provider and scrollbar highlights with the active theme color.
- Runtime: fixed desktop event delivery, SSH cleanup, and mini-chat hand-off reliability.

## [1.0.1] - 2026-06-12

- UI: added session activity badges, permission notifications, done-not-committed prompts, diff comment summaries, and loading/error polish for desktop workflows.
- Security: hardened AX Code integration startup/proxy handling and desktop-native path boundaries.
- Windows: corrected session sorting and async file reads in the desktop server proxy.

## [1.0.0] - 2026-06-11

- Desktop: hardened updater error handling, sidecar shutdown, resource path validation, and packaged search paths for the first stable AX Code Desktop release.
- Server: preserved leading slashes in file-search requests so desktop search endpoints resolve correctly in packaged builds.

## [0.12.1] - 2026-06-11

- Desktop: restored the leading slash in the packaged health-check URL so the desktop boot probe calls `/api/global/health` correctly.

## [0.12.0] - 2026-06-10

- Desktop: tightened the AX Code runtime boundary with shared endpoint contracts, SDK version gates, and runtime readiness forwarding.
- Server: tracked SDK handle exits and surfaced runtime readiness state through the desktop server health path.
- Performance: reduced desktop runtime overhead and moved integration paths toward the public AX Code UI/API surface.
- Internal: added boundary-hardening checks and planning docs for search index ownership and desktop runtime consolidation.

## [0.11.1] - 2026-06-08

- Config: reload providers, agents, commands, and skills in the background so settings changes no longer block the UI.
- Config: added shared background reload handling and route coverage for non-blocking AX Code config refreshes.

## [0.11.0] - 2026-06-08

- Desktop: isolated the managed AX Code runtime behind desktop-only bridge headers and hardened server access against browser-origin requests.
- Desktop: added startup diagnostics for packaged server failures, including manifest checks, executable checks, port checks, and log tailing.
- Release: added a packaged Electron smoke test gate so desktop release builds verify app startup before publishing.

## [0.10.2] - 2026-06-08

- UI: removed the remaining CSS mask rendering paths from scroll-shadow and reveal surfaces to avoid masked rendering artifacts.

## [0.10.1] - 2026-06-08

- Desktop: isolated the bundled web server into an Electron `utilityProcess` and moved renderer hot paths off unbounded synchronous work.
- Desktop: packaged the Electron server process explicitly and waits for graceful server shutdown before quit.
- Git/Remote SSH: hardened remote command probing by shell-quoting command names before execution.
- Sync/UI: kept sessions with pending questions visible while trimming event windows and bounded long-running in-memory Maps.
- CI: split Windows release builds by architecture to avoid cross-architecture native module reuse.

## [0.10.0] - 2026-06-08

- Security: removed browser/server voice, TTS, STT, and microphone permission surfaces from AX Code Desktop.
- Security: removed built-in Cloudflare/ngrok public tunnel provisioning and related CLI, settings, docs, and server routes.
- SDK: refreshed the vendored AX Code JavaScript SDK from `defai-digital/ax-code` and kept desktop integration on the current v2 app API.
- Desktop: completed the AX Code Desktop naming cleanup, English-only UI cleanup, and canonical AX Code package usage for remote SSH installs.
- Release: added Windows arm64 packaging support and per-architecture update manifest merging.

## [0.9.2] - 2026-06-07

- Release: moved minisign signing into the GitHub release workflow, pinned the release public key, and requires signature coverage before publishing release drafts.
- Desktop: refreshed the Windows icon asset used by Electron packaging.
- Docs: consolidated desktop documentation around the maintained web and Electron surfaces, including release, install, proxy, tunnel, and security guidance.

## [0.9.0] - 2026-06-06

- Release: added a guarded GitHub release publishing script with local validation, tag creation, workflow watching, and optional minisign signature upload.
- Release: documented minisign key generation, artifact signing, and the GitHub publishing workflow.
- Branding: refreshed web favicon and logo assets, including a 512px touch icon.

## [0.8.0] - 2026-06-06

- Git: surface fetch errors when resolving an existing remote branch instead of silently swallowing them.
- Settings: align settings copy with desktop support status.
- Cleanup: remove unused mobile context usage view, unused git sync translations, and redundant code paths.

## [0.7.0] - 2026-06-06

- Runtimes: removed the unsupported VS Code extension and mobile/PWA runtimes — the app now targets the desktop and web experiences only, dropping the associated dead code, layouts, and update branches.
- Git: clarified push behavior and removed the implicit auto-push of commits and branches.
- Docs: rewrote the README around desktop downloads and added direct release download links.
- Internal: centralized viewer-mode, browser-voice, and git-conflict preferences, moved legacy settings resources, and removed unused exports/parameters and stale comments.

## [0.6.6] - 2026-06-06

- Release: macOS desktop artifacts are now Apple Silicon only; release, smoke, Electron updater, and legacy Tauri updater manifest paths no longer build or require macOS x64 artifacts.
- Desktop/Windows: rebuilt the Windows app icon as a 256x256 ICO so electron-builder can produce the unsigned Windows installer and portable zip.

## [0.6.5] - 2026-06-06

- Branding: aligned the settings source namespace, notification fallbacks, issue template text, About dialog title, and theme metadata with AX Code Desktop while preserving legacy compatibility paths.

## [0.6.4] - 2026-06-06

- Release: fixed the desktop packaging pipeline — macOS and Windows builds now package correctly (electron-builder config and Windows binary resolution), and npm registry publishing is opt-in and non-fatal so it no longer blocks releases.

## [0.6.3] - 2026-06-06

- Release: the release workflow now skips signing, notarization, and npm publish gracefully when their secrets aren't configured, so a release still publishes unsigned desktop artifacts and the npm tarball instead of failing.

## [0.6.2] - 2026-06-05

- Chat: added an execution-mode selector (Manual / Autonomous / Supervised long-run) to the composer toolbar.
- Desktop: the in-app updater now uses AX Code's own release channel instead of surfacing inherited package metadata and release notes.
- Updates: the web/CLI update source is now configurable via env and no longer defaults to inherited upstream endpoints; with nothing configured it reports no update without phoning home.
- Desktop/Windows: added a portable zip build alongside the installer, and renamed the published npm tarball to ax-code-web.
- Chat: fixed a scroll-spy bookkeeping leak that retained detached nodes.

## [0.6.1] - 2026-06-05

- Desktop: renamed the packaged app to AX Code Desktop and removed the startup splash window.
- Desktop: fixed packaged startup failures caused by missing bundled server assets and JSONC parser internals.
- Chat: reduced send latency by lowering the upstream SSE reconnect delay.
- Sync: fixed relative changed-file path matching and an upstream SSE reader leak.

## Pre-Rebrand History

Earlier upstream history is intentionally omitted from this AX Code Desktop changelog. Current release notes should describe AX Code Desktop only; legacy implementation names belong in compatibility notes when they are required for paths, environment variables, or endpoint names.
