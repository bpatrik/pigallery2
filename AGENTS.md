# AGENTS.md

Guidance for AI coding agents (Claude Code, Junie, Codex, Cursor, Copilot, ...) working on PiGallery2.
Human contributors: see the [contribution guide](docs/development/contributing.md) and [extension docs](docs/development/extensions/index.md).

## Project overview

PiGallery2 is a fast, directory-first, read-only photo gallery for low-resource servers (e.g. Raspberry Pi).
Existing photos are never modified; the optional upload (`Upload` config, off by default) only adds new files.

- Language: TypeScript everywhere; `tsc` emits `.js` next to each `.ts` file (git-ignored).
- Backend: Node.js + Express + TypeORM. Config via [typeconfig](https://github.com/bpatrik/typeconfig)
  (same maintainer, so it can change when PiGallery2 needs it).
- Frontend: Angular.
- Databases: SQLite (default) and MySQL/MariaDB. Both must keep working.

## Priorities

- **Weak backend, reasonable frontend.** Always assume the server is a Raspberry Pi class device (slow disk, little CPU and RAM),
  while the browser is a normal phone/desktop. Push work to the client when it makes sense; keep server queries lean.
- **Dev velocity matters.** This is a single-maintainer project. Prefer simple, direct solutions over abstractions,
  backward-compatibility shims or migration code.
- **Stay close to framework defaults.** Prefer the industry-standard, framework-default setup (e.g. what `ng new` generates)
  over keeping how a legacy setup behaved or adding custom config, so `ng update` and other upgrade scripts keep working.
- **Latest stable, not bleeding edge.** Any API that is stable in a given package/framework (e.g. Angular) version we're on may be used, also one that
  only became stable in the latest major (e.g. `resource()` in angular v22), when it fits the task and moves the code towards the
  current standard (e.g. signals). Don't migrate working code to a new API just because it exists (e.g.: do not migrate to signals, when signals were first introduced in angular v16).
  Never use experimental or developer-preview APIs. Move to the current standard rather than keeping a legacy pattern or a one-off exception (both are tech debt),
  but don't change working code that's outside the task.
- **DB breaking changes are fine.** The DB is treated as a cache of the photo folder: bump `DataStructureVersion`
  and the app drops and rebuilds the DB on startup (users are kept). No migrations needed.
- **Config breaking changes: avoid if easy.** Keep existing config keys working when that's cheap,
  but don't let config compatibility block a good feature.
  The minimum: the app starts with the default config and the DB of the last two releases, and going back one release works,
  or the docs tell how to fix it (release checklist, step 5a). So don't rename or remove a config key or enum value without trying it.
- **Avoid new dependencies.** Prefer a simpler feature without one; what needs a library for a niche case can be an extension.
- **Keep the core small.** PiGallery2 is a hobby project, done in the maintainer's free time next to a day job and a family:
  about 1-2 releases and 4-5 medium features a year. Every new setting or code path is maintenance work for one person,
  so niche features belong in extensions, not in the core.

## Contributing a feature (not the maintainer)

The maintainer mostly merges bug fixes. Feature PRs have a low chance of being reviewed, let alone merged.
If you work with anyone other than the maintainer (see "Maintaining this file") and the task adds a feature
or changes behaviour (not a bug fix), tell them this up front, before writing code, and ask in this order:

1. **Can it be done with an existing setting?** Check the config (`src/common/config`,
   `docs/user-guide/configuration.md`); the admin page's "Under the hood" mode shows all settings.
2. **Can it be done with a theme?** A theme (`Gallery.Themes`) adds custom CSS to every page, so look changes
   (and hiding or pinning UI elements) usually need no code change.
3. **Can it be done with an [extension](docs/development/extensions/index.md)?** Extensions can also change the config
   and set the theme themselves, so an extension can bundle a setting and CSS change for others to install.
   If the extension API is missing a hook, a small PR that extends it is more likely to be merged than the feature itself.

Only if none of these work, suggest opening an issue to discuss it with the maintainer before writing the PR.

## Repository layout

- `src/backend` – server
  - `routes/` – HTTP API declarations (`routes/admin/` for admin endpoints).
  - `middlewares/` – thin validation/transformation; auth in `middlewares/user/AuthenticationMWs.ts`.
  - `model/database/` – business logic managers (`GalleryManager`, `IndexingManager`, `SearchManager`, `AlbumManager`,
    `PersonManager`, `CoverManager`, `ProjectedCacheManager`, `SQLConnection`, ...).
  - `model/database/enitites/` – TypeORM entities, incl. `album/` and `person/` subfolders
    (the folder name typo is legacy; don't rename it).
  - `model/fileaccess/` – disk scanning (`DiskManager`), metadata loading, `fileprocessing/` (photo/video conversion).
  - `model/jobs/` – scheduled jobs (indexing, thumbnail generation, cover filling, ...).
  - `model/extension/` – extension runtime (`IExtension.ts` is the public extension API).
  - `model/diagnostics/`, `model/messenger/`.
- `src/common` – shared by backend and frontend: DTOs in `entities/`, config in `config/private` (server) and `config/public` (client),
  search query parsing, `DataStructureVersion.ts`.
- `src/frontend` – Angular client (`app/ui`, `app/model`, `app/pipes`); translations in `src/frontend/translate/messages.*.xlf`.
- `extension/` – `pigallery2-extension-kit` package sources (incl. the agent skill in `skills/`) and the extension `REPOSITORY.md`.
- `test/` – `backend/unit`, `backend/integration`, `common/unit`, `frontend` (translation checks), `playwright` (e2e).
  Angular component specs live next to the code as `src/frontend/**/*.spec.ts`.
  Unit specs mirror the folders and file names of the code they test (e.g. `src/backend/model/extension/api/X.ts` →
  `test/backend/unit/model/extension/api/X.spec.ts`); move them along when the code moves.
- `docs/` – mkdocs site. `docs/user-guide/configuration.md` is generated: run `npm run generate-man` after config changes.

## Build and test

Edit only `.ts` files; never hand-edit or commit generated `.js` / `.js.map` files.
Use reasonable deadlines: usually nothing should run for more than 3 minutes, so set a timeout and investigate instead of waiting longer.

- Compile backend + tests: `npm run build-backend` (plain `tsc`). Mocha runs the compiled `.js`, so compile before running tests.
- Backend tests: `npm run test-backend` (config in `.mocharc.js`).
  - The server can't start without a frontend build in `dist` (`Localizations.init` reads it), so the integration tests
    fail in their `before all` hooks and the run hangs. In a fresh worktree, build the frontend or copy `dist/en` from the main checkout first.
  - Every backend spec starts its top-level `describe` with `before(TestHelper.resetConfig)`: defaults plus cli/env,
    never the local `config.json`. Use it (not `Config.load()`) wherever a test needs a clean config.
  - Tests must not leave servers, sockets, timers or child processes open: mocha then never exits (CI fails on the step timeout).
    `test/backend/OpenHandles.ts` lists what keeps the process alive 10 s after the last test.
- Single file: `npx tsc && npx mocha test/backend/unit/middlewares/GalleryMWs.spec.js`
- Frontend unit tests: `npm run test-frontend` (Vitest in jsdom, no browser needed). Single file: `npx ng test --watch=false --include=<path>.spec.ts`.
  - The test setup is Angular's default (no Vitest config or setup file); keep it that way. Each spec is self-contained.
  - jsdom has no layout and lacks some browser APIs (`matchMedia`, `animate`, clipboard). Prefer faking the dependency
    through TestBed providers; otherwise stub it in the spec and remove the stub in `afterEach`.
  - Spec files share one global scope. `vi.spyOn()` on anything that outlives the test (globals, `console`, static helpers)
    needs `vi.restoreAllMocks()` in `afterEach`. `vi.spyOn()` calls the real method unless you mock it.
  - Use `vi.useFakeTimers()` + `await vi.advanceTimersByTimeAsync()`, not `fakeAsync`/`tick` (they don't work without
    a zone-aware test runner), and call `vi.useRealTimers()` in the spec's `afterEach`.
  - A spec that loads `EnumTranslations` (e.g. through the `Stringify*` pipes) must first
    `import '<…>/common/config/public/Config';`, like `main.ts` does; otherwise the private config's asserts throw on load.
- Lint: `npm run lint`.
- Frontend dev build (watch): `npm run run-dev`; one-off: `npx ng build --configuration=dev --watch=false`. Run the server: `npm start`.
- E2E (Playwright, `test/playwright`): needs a frontend build in `dist`. `npm run test-e2e` (`playwright test`) starts the e2e server (`npm run start-e2e-server`) itself
  (port 8080, resets `test/e2e`). Locally it reuses a server that already runs on 8080, so stop your own server first or the tests
  run against your DB. `E2E_PORT=8091 npm run test-e2e` runs it on another port (e.g. in parallel git worktrees). Single file: `npm run test-e2e -- share`; debugging: `npm run test-e2e-ui` (UI mode), or `--trace on` + `npx playwright show-trace`.
  It covers login (wrong password, deep links, logout, a session that ends while the app is open), gallery (filters, blog, map, lightbox, video, URL deep links),
  folder navigation, search, faces, albums, sharing (incl. its expiry and who may share), zip downloads, the photo frame, the random link, the admin page (settings, jobs, users), extension actions and error paths.
  The e2e server loads the TypeScript extension of `test/playwright/fixtures/extensions` (its buttons only show in `media/extension actions`).
  `playwright.config.ts` type-checks and transpiles it first (`fixtures/extensions/build.ts`: `.ts` → CommonJS `.js`, client `.mts` → `.mjs`), so a type error fails the run.
  The `mobile` project (Pixel 7, real touch events; `swipe()`, `pinch()`, `doubleTap()` of `helpers.ts`) runs `lightbox.spec.ts` and `navigation.spec.ts`;
  `mobile-sanity` runs the sanity tests tagged `@sanity` on the same phone. Set a desktop viewport with `test.use(desktopViewport(...))`
  (a phone keeps its own), and use helpers that handle the phone navbar (tabs and Share are in the menu: `expectNavbar`, `clickNavbarTab`).
  - The lightbox controls, and so its keyboard shortcuts, only exist once the opening animation ended: wait for
    `app-lightbox-controls #rightArrow` before pressing a key, or the key is lost.
  - `global-setup.ts` indexes all folders, creates a normal user and saves both sessions. Tests start logged in as admin;
    `test.use(asNormalUser)` / `test.use(notLoggedIn)` from `helpers.ts` start as the normal user / a guest.
  - Tests run in parallel against one server, so non-idempotent tests must be isolated: don't depend on data that other tests change
    (e.g. sharings of the same folder), give data a test adds a unique name and delete it afterwards (see `albums.spec.ts`).
    Server-wide changes (config, jobs) belong in `global-setup.ts`, or in `admin-config.spec.ts`: its `admin-config` project runs after the others.
  - Every screen has a sanity test (`... should look right`, tagged `@sanity`): one `test()` per screen and role with `expect.soft()` checks
    of what a person notices right away, incl. `expectNoHorizontalScroll()` (on the screen and with the lightbox open).
    Extend it rather than adding a new test that opens the same screen.
  - Wait for conditions (`expect(...)`, `page.waitForResponse()`), not fixed timeouts. Mark tests of not yet implemented behaviour
    with `test.fail()` (Vitest: `it.fails()`; mocha: `expectToFail('#<issue>', check)` of `test/backend/KnownFailures.ts`, see `SharingRouter.spec.ts`).
    CI counts them as "Known failures" in the job summaries.
  - The e2e server serves `test/playwright/media`: the test photos and edge cases (accented folder name, broken image,
    empty folder, timestamps, duplicates). Add test-only files there. `demo/images` is the public demo page and the docs
    screenshots: keep it a nice-looking showcase, and don't let tests depend on it.
  - Browser: `npx playwright install chromium` once. Cloud sessions have a Chromium in `/opt/pw-browsers` but can't download one;
    if its revision differs from what `@playwright/test` expects, symlink the expected `chromium-<rev>` and
    `chromium_headless_shell-<rev>` folders there to the installed ones.
  - Docs screenshots (skipped by default): `DOCS_SCREENSHOTS=true npm run test-e2e -- docs-screens` saves them to `test/playwright/screenshots`.
    It starts its own server (`start-docs-e2e-server`) on the demo photos in `demo/images`.
  - CI writes a per-spec table to the job summary (`jq` over the json reporter's `test-results/results.json`, see `ci.yml`),
    and a table of the unit tests (parsed from their output).
- Test output is long (server logs, browser console warnings) and Vitest colours it. Save it to a file, strip the colours and
  read only the summary:
  - backend: `TEST_MYSQL=false npm run test-backend > <tmp>/be.log 2>&1; grep -aE "passing|failing|pending" -A40 <tmp>/be.log`
  - frontend: `npm run test-frontend > <tmp>/fe.log 2>&1; sed 's/\x1b\[[0-9;]*m//g' <tmp>/fe.log | grep -E "FAIL|Test Files|Tests "`
  - e2e: `npm run test-e2e > <tmp>/e2e.log 2>&1; sed 's/\x1b\[[0-9;]*m//g' <tmp>/e2e.log | grep -avE "WebServer" | grep -aE "passed|failed|flaky|^\s+[0-9]+\) "`
    (expected failures of `test.fail()` print a ✘ but count as passed).

### Tooling

- `gh issue view <n> --comments` prints only the comments when not run in a terminal; read the body with
  `gh issue view <n> --json body --jq .body`. Outside the repo folder pass `--repo bpatrik/pigallery2`.
- Whether an Angular API is stable: its JSDoc tag in `node_modules/@angular/*/types/*.d.ts`. `@publicApi <version>` is stable
  since that version; `@experimental` and `@developerPreview` are not.

### Running the app

To try a change in the real app, run the server against a throwaway config and DB (like `start-e2e-server` in `package.json`)
so the maintainer's own `config.json` and DB are not touched:

- `node ./src/backend/index --config-path=<tmp>/config.json --Database-dbFolder=<tmp> --Server-port=8080`
- An empty DB gets the default user `admin` / `admin`.
- For a different admin, enforce one on the CLI:
  `'--Users-enforcedUsers=[{"name":"tester","role":"Admin","password":"tester"}]'`.
- `npm run run-dev` builds the frontend continuously (English only, into `dist/en`), so frontend edits show up on reload.
- Start it in the background and stop it by PID (`node ... & echo $! > <tmp>/pid`, later `kill $(cat <tmp>/pid)`).
  Don't `pkill -f` a pattern that also matches your own shell command.
- Dev bundles have unhashed names; the server revalidates them with their ETag, so a normal reload picks up a rebuild.
- Admin settings show only the basic fields by default; switch the mode to "Under the hood" to see all of them.

### Cloud / container sessions

- Cloud sessions can push only their own branch: no tags, no GitHub releases or release assets. Leave those to the maintainer.
- Dependencies come from the environment's setup script (`npm ci`). If `node_modules` is missing, run `npm ci`
  without `--ignore-scripts`: tests need the native `better-sqlite3` build and the `ffmpeg-static`/`ffprobe-static` downloads.

### SQLite vs MySQL tests

DB tests (`test/backend/DBTestHelper.ts`) run every suite on both SQLite and MySQL.
MySQL needs a running MariaDB (see "MySQL / MariaDB tests" in the contribution guide).

- **During development, SQLite only is enough.** Skip MySQL with `TEST_MYSQL=false`:
  - bash: `TEST_MYSQL=false npm run test-backend`
  - PowerShell: `$env:TEST_MYSQL="false"; npm run test-backend`
  - single file (bash): `TEST_MYSQL=false npx mocha test/backend/unit/model/sql/SearchManager.spec.js`
- Only run MySQL tests when the task explicitly fixes a MySQL failure; otherwise you may suggest it but don't need to.
- **Before committing**, it is recommended to run the full suite including MySQL.

## Architecture notes

- **Extension backend layout** (`model/extension/`): `object/` is the extension object and everything it hands out (sub-APIs, UI, routes);
  only `ExtensionManager` imports from it (ESLint enforces it). `events/` holds the hook points the core managers use,
  `install/` the repository, installing and the app version check, `config/` the config templates. `IExtension.ts` stays put: the kit ships its path.
  An extension's only id is its folder name (config key, `extensionId`, first url segment). `ExtensionRouter` mounts the
  extension routes; the manager's dispatcher matches the id, so routes are registered without it; urls encode it
  (`ExtensionActionUtils.extensionPath`). The events (`events/ExtensionEvents.ts`) are one set for the whole app:
  a test that starts an `ExtensionManager` must `cleanUp()` it, or its handlers stay for the next tests.
- **Extension code stays in the extension folders** (`model/extension/`, `frontend/app/ui/extension/`): a hook into a core
  component or manager is a few lines (e.g. one tag in a template, one event call); the logic, state and tests live in an
  extension service or component.
- **Extension clean up**: the app undoes everything an extension registers through its extension object
  (`ExtensionResourceTracker`; a new sub-API tracks its registrations there too). What the extension creates itself (timers, child processes,
  changes through `_app`) is the extension author's job in `cleanUp`.
- **Extension data** that must last (files, caches, downloaded models) lives in the extension's own folder (e.g. `data/`): an update keeps it,
  deleting the extension removes it. Not in `DBFolder` or the app's DB (a DB rebuild drops extension tables).
- **Settings that point to something of an extension** (e.g. the navbar link of its page) stay valid while that is missing (extension off,
  failing or not installed): the settings check accepts them, the app skips them, the admin page shows them as missing.
  Deleting the extension removes such a setting only if it is useless without the extension and clearly belongs to it.

- **Projection-aware caching**: directory/album/person/search results are cached per user projection
  (allow/deny lists + sharing context) via `ProjectedCacheManager` and `Projected*CacheEntity`.
  `SessionContext` carries the projection and its `projectionKey` hash. Changes that affect what a user may see must keep these caches correct.
  The allow/block lists hide folders and photos, never the app: with lists that can't be used, the login works and the gallery is empty.
- **Indexing**: filesystem scanning and reindexing (`IndexingManager`, `DiskManager`, `ReIndexingSensitivity` config) are
  performance-critical on slow disks.
- **Sessions**: the session lives in the signed `cookie-session` cookie. `req.session.stamp` (see `SessionManager.getSessionStamp`)
  ties it to its user or sharing DB row, and `AuthenticationMWs` ends the session once that row changes. Only `AuthenticationMWs`
  starts, restores or ends sessions. Call `SessionManager.invalidateSessionCache()` after every write to users or sharings.
  An illegal move (`NOT_AUTHORISED`, HTTP 403) logs the user out in the frontend (`error.interceptor.ts`); a wrong password does not.
- **Albums** are saved searches: an album links to its search (`/search/<query>`), not to an album URL.
  The link of a deleted album keeps working as a plain search; that's intended.
- **Request flow**: see "Case-study: Listing a directory" in the contribution guide.
- **Roles** (`UserRoles`): in practice LimitedGuest (sharing links), User and Admin. Guest is rarely used; Developer only
  exists when set by hand in the DB (e.g. for more detailed errors). Nobody can grant a role above their own (settings
  role options, `SettingsMWs`, `UserMWs`) or change a user above it (`UserRequestConstrainsMWs.notAboveOwnRole`). A role setting that is already above the own role
  (e.g. Developer set by a Developer or in the config file) still shows on the settings page, so an Admin can lower it. Role settings that a router passes to `AuthenticationMWs.authorise()` are read
  once at start, so they get `uiResetNeeded: {server: true}`.
- **Config**: typed `typeconfig` classes in `src/common/config`; `tags: {client: true}` / public config is sent to the browser,
  so never put secrets there.
- **Local filters** (`ui/gallery/filter`): modelled on Lightroom's top filter bar and minimalistic on purpose: no checkboxes, "Select only this" shows
  on hover (always on a touch screen), the number of photos over time is hidden by default. Keep this look; only refine it.

### Frontend state (signals)

The app is zoneless and every component is `OnPush`: a view only updates after a signal change, a template/host event
or an input change. A plain field set from a timer, promise or third-party callback never renders.
State read in templates is a signal; derived state is `computed()`/`linkedSignal()`. HTTP, timers and router events stay RxJS,
bridged with `toObservable()`/`toSignal()` (to await a signal: `firstValueFrom(toObservable(...))`).
A service that a component only injects to get it running has an explicit `start()` that the component calls, not a side effect
of its constructor: an injected field that nothing uses is confusing.
Templates don't call methods: values a template needs, also per item of an `@for`, are computed in the component's `.ts`
(e.g. a `computed()` that maps the list to `{item, link}` rows). A new pipe only for a transform that several templates use;
never for logic used in one place.

Pitfalls seen so far:

- Effects run after the constructor and asynchronously; in specs run them with `TestBed.tick()`.
  `AuthenticationService` must not send requests from its constructor: the error interceptor injects it (NG0200).
- A `linkedSignal` only remembers values that were read. `resource()` falls back to its `defaultValue` while it loads new params.
- A signal view query (`viewChildren()`) returns fresh results whenever it is read. A template checked before that view
  (e.g. the lightbox reading the grid's photos) then gets NG0100 in dev mode; see #1271.

## Rules for changes

- `src/common` is shared by the backend and the frontend: it never imports from `src/backend` or `src/frontend`
  (`config/private/Config.ts` and `PrivateConfigClass.ts` still do; don't add more).
- Reuse before you write: know the shared helpers (`src/common/Utils.ts`, `SearchQueryUtils.ts`, `UploadUtils.ts`,
  `frontend/app/ui/EnumTranslations.ts`, `backend/model/database/enitites/EntityUtils.ts`, the frontend `*.helper.ts`) and use them
  instead of duplicating code. A general function that isn't tied to an entity, above all one that both the backend and
  the frontend can use, goes to `src/common/Utils.ts` (or the more specific `*Utils.ts`).
- Config enums live in `src/common/config/Enums.ts`, which imports nothing: the extension kit ships it and `common/entities` as its runtime code.
- Routers contain no logic: they only list the middlewares of each path. Put the logic in `*MWs` classes.
- Middlewares are only called from routers. Helpers shared inside a middleware class are private;
  services and managers return values instead of using `res`.
- Avoid heavy queries, N+1 queries and loading full tables on the server; prefer projections and pagination.
- Keep TypeORM queries portable between SQLite and MySQL.
- Changed any TypeORM entity? Bump `DataStructureVersion` in `src/common/DataStructureVersion.ts`.
- sharp's `config.libvips` must not exceed the oldest libvips of the Alpine and Debian images (they build sharp against
  the distro libvips). `ConfigDiagnostics.testSharp` fails the Docker build otherwise.
- Every `@ConfigProperty` needs an explicit `type` (and `arrayType` for arrays): the frontend is built without decorator metadata,
  so typeconfig can't infer it there. `test/common/unit/config/ConfigTypes.spec.ts` checks this and snapshots the resolved types;
  after an intended config change, regenerate the snapshot with `UPDATE_CONFIG_SNAPSHOT=true`.
- A new config entry gets the GitHub issue that explains why it exists (`tags: {githubIssue: <n>}`), when there is one:
  the settings page links it, so users find the background there.
- Never expose private config values or another user's data to the client.
- CodeQL must stay green on every PR. The only accepted alerts are the missing rate limiting ones: rate limiting is the
  reverse proxy's (e.g. nginx) job. Fix the code rather than dismissing an alert, also when it can't be exploited in
  practice, and avoid patterns CodeQL can't prove safe (e.g. stripping HTML with a regex).
- Only admins learn the app version (it tells which known bugs a server has): the `buildInfo` of `index.html` and
  `/admin/release-notes`. Don't put it into the bundle, headers or other non-admin responses.
- **Release notes**: a user-visible change (feature, behaviour change, and above all a breaking change: DB rebuild, config,
  extension API) adds a short line to `RELEASE_NOTES.md` in the same change. Best effort: the release checklist reviews it.
  End the line with the `package.json` version (` [3.9.4-edge]`); retag a line you reword. Edge admins get the "What's new" popup for lines newer than they confirmed.
  Admins read that file in the app, so write it for users.
- Build app URLs with `Config.Server.getAppUrl()` / `getApiUrl()` / `getPublicUrl()` (they handle `urlBase` and `publicUrl`);
  don't concat `urlBase`, `apiPath` or `publicUrl` by hand.
- Add or adjust tests under `test/` for behaviour changes.
- Fix bugs test-first (TDD): write a test that reproduces the bug, see it fail, then fix it.
  If a reproducing test isn't reasonably feasible (e.g. needs real hardware, timing or a browser-only quirk),
  don't sink time into it: fix the bug and say why there's no test.
- New UI strings must use Angular i18n (`i18n` attributes / `$localize`); `npm run merge-new-translation` updates the `.xlf` files.
- Support non-ASCII text everywhere: accented and other Unicode characters in file/folder names, paths, URLs,
  metadata (keywords, captions, person names) and search, on both SQLite and MySQL.
  Search and sorting should handle accents sensibly (e.g. locale-aware `localeCompare`).
- Translation-friendly UI: translate whole sentences with placeholders instead of concatenating pieces
  (word order and suffixes differ between languages), expect much longer words than in English without breaking the layout,
  format dates and numbers by locale, and don't assume a "first name last name" order.
- Prefer implementing new features as extensions when feasible (see contribution guide).
- Extension API changes also update its docs for each reader: the JSDoc of `IExtension.ts` / `IClientUIConfig.ts` (complete, the kit ships it),
  `docs/development/extensions/reference.md`, and for a new rule or pitfall the agent skill `extension/skills/pigallery2-extension/SKILL.md`.
  `index.md` and `first-extension.md` there are for home lab users with little coding experience: plain words, diagrams, no internals.
- Breaking changes to the extension API: make the TypeScript types reject the old usage, and handle it gracefully at runtime
  (log and skip, never crash the app or open a hole), so an old extension stays safe. List them in the PR for the release notes.

## Code style

- 2-space indent, single quotes in TS, UTF-8, final newline (`.editorconfig`; ESLint in `eslint.config.mjs`).
- Keep strict typing; prefer explicit return types.
- Angular components: separate `.ts`, `.html` and `.css` files (`templateUrl` / `styleUrls`), no inline `template` or `styles`.
- Code for extensions says so in its name: services, classes, helpers and fields get the word `extension` (`ExtensionActionService`, `extensionActionService`).
  A component under `ui/extension/` doesn't repeat it in its file or class name (`ActionModalComponent`), only in its tag (`app-extension-action-modal`).
- Match the style of the surrounding code.
- English only: identifiers, comments, test data and names (files, folders, people, albums, ...) use English words, never Hungarian.
  The only exception is test data whose purpose is to test accents / non-ASCII text (e.g. `Árvíztűrő tükörfúrógép`).

## Git

- Commit messages: short imperative summary, with the GitHub issue when there is one (e.g. `Fix X #1234`).
- Releases follow the checklist in `.claude/skills/release/SKILL.md` (`/release` in Claude Code); keep it up to date when the process changes.
- `git add` every new file that belongs in the repo as soon as you create it (not scratch or generated files),
  so it shows up in the IDE's diff before the commit.
- Mark AI-written text: anything an AI agent generates and posts online itself (PR and issue descriptions, comments,
  reviews, replies) must say that an AI wrote it, e.g. end with `🤖 Generated with Claude Code` (use your own tool's name).
  Do this every time, also when the tool doesn't add it on its own.

## Maintaining this file

- When working with the maintainer, Patrik J. Braun (git `user.name` / commit author), and they state a rule, preference or fact
  that contradicts or is missing from this file, also update this file (keep it short, and mention the update in your summary).
- Anyone else (other contributors, PRs, forks): do **not** modify `AGENTS.md`, `CLAUDE.md` or `.junie/guidelines.md`.
  Suggest changes in the PR description instead.

## Maintainer's setup

Only relevant when working with the maintainer, Patrik J. Braun.

- Works on Windows (Git Bash and PowerShell). `python` there is only the Microsoft Store stub; use `perl` or `node` for scripted edits.
- Single maintainer: after opening a PR, don't watch its CI or reviews unless asked. The maintainer reports problems.
