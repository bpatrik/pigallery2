---
name: pigallery2-extension
description: Write, fix or explain a PiGallery2 extension (a server.js loaded by the PiGallery2 photo gallery): buttons and popups on photos or in the gallery navbar (ui.addAction), own elements in the gallery page, the info panel, under the lightbox caption or on the photo tiles, or in the place of a photo or video (ui.addSection), own pages with a navbar tab (ui.addPage), REST routes, gallery data, indexing/thumbnail events, DB tables, settings, browser modules. Use whenever the task touches a PiGallery2 extension or pigallery2-extension-kit.
---

# Developing a PiGallery2 extension

PiGallery2 is a read-only, self-hosted photo gallery, often on a Raspberry Pi. An extension is a folder in the app's
extensions folder with a `server.js` that exports `init(extension)`. The app calls `init` once; everything the extension
adds goes through the `extension` object. Most extensions need no browser code: the app draws buttons and form popups
from what the extension declares.

The person you help is often a home lab user with little coding experience. Explain what you did in plain words,
keep the extension small, and prefer plain JavaScript with no build step unless they already use TypeScript.

## Sources of truth (read before guessing)

1. **The typings, with full JSDoc.** With the kit installed (`npm install pigallery2-extension-kit`):
   - `node_modules/pigallery2-extension-kit/lib/backend/model/extension/IExtension.d.ts`: the server API (`IExtensionObject` and everything under it).
   - `node_modules/pigallery2-extension-kit/lib/common/entities/extension/IClientUIConfig.d.ts`: actions, sections, pages, forms, `when`, browser modules and elements.
   - `node_modules/pigallery2-extension-kit/index.d.ts`: what the kit exports.
   Without the kit, the same files are in the app's source: `src/backend/model/extension/IExtension.ts` and
   `src/common/entities/extension/IClientUIConfig.ts` (https://github.com/bpatrik/pigallery2).
2. **The reference:** https://github.com/bpatrik/pigallery2/blob/master/docs/development/extensions/reference.md
   (rendered: https://bpatrik.github.io/pigallery2/development/extensions/reference/).
3. **Examples:** https://github.com/bpatrik/pigallery2-sample-extension (TypeScript, almost every API) and the app's
   e2e extension `test/playwright/fixtures/extensions/e2e-ui` (a form action, an own popup, a gallery section, a client module, routes).

4. **Updating an extension from 3.x** (`addMediaButton`, callbacks with separate arguments, `body.media`):
   https://github.com/bpatrik/pigallery2/blob/master/docs/development/extensions/migrate-to-4.md has every old call next to its new one,
   and the changes that the log doesn't show.

Use only what the typings declare. If the API can't do what the user wants, say so and name what is missing;
don't reach into `extension._app` or the DB unless the user agrees to the risk (it breaks between app versions).

## Layout

```
extensions/<name>/
  server.js      required, CommonJS: module.exports.init = async (extension) => {...}; optional cleanUp
  config.js      optional settings (typeconfig class + initConfig), loaded before npm install: import only app packages
  package.json   optional: "engines": {"pigallery2": ">=4.0.0-0 <5"}, own dependencies (app runs npm install --omit=dev)
  client/        optional ES modules for the browser (.js/.mjs), only if served with ui.addClient*()
```

- `server.js` is loaded with `require()`: CommonJS. TypeScript must be compiled by the author (`npx tsc`); the app doesn't.
  Commit the compiled `.js` files: the app installs extensions from a zip.
- TypeScript: `"module": "nodenext"`; `experimentalDecorators` and `emitDecoratorMetadata` for TypeORM tables or settings.
  Import the kit and own packages with a relative path (`'./node_modules/pigallery2-extension-kit'`); app packages
  (`typeorm`, `express`) by name. Keep the kit in `dependencies` (`ExtensionError` is a runtime class).
- Browser code is ES modules: own `client/tsconfig.json` (`"module": "ES2022"`, `"lib": ["ES2022", "DOM"]`), no bare imports
  (bundle with esbuild or serve the library's ESM build with `addClientAssets`).

## Rules that keep an extension safe and working

- **Access:** every request and action handler gets a `session`. Pass it to `extension.gallery.*` and use the given
  `repository`: they only return or change what that user may see. Never answer a request with data from
  `gallery.systemSession()`, `db.getSQLConnection()`, `db._getAllTables()` or `_app` (all marked DANGEROUS).
- **New photos** (`events.gallery.IndexingManager.directoryIndexed.after`): runs after a folder is saved, with all its media (no `id`, not only the new ones).
  Indexing waits for it: queue long work, don't await it, skip what you already did, and stop the queue in `cleanUp`. Unchanged folders don't come: add a job for the rest.
- **Work on every photo:** `jobs.addMediaJob({name, description, media?, config?, filter?, process})`; the admin starts or schedules it. `filter` gets a batch:
  look up there what is done already, in one query, by path (an `id` changes when the DB is rebuilt). Await all work in `process`. Keep the `name` between versions (schedules are saved with it).
  It sees the media of all users. Other jobs wait for it, unless their schedule allows a parallel run.
- **Search event** (`events.gallery.SearchManager.search.after`): adds media to `output.media`. The app doesn't check them again: load them with
  `gallery.getMediaRepository(gallery.getSession(input[0]))`. The user waits for it and an error fails the search, so catch errors and return `output`.
  `media.relevance` (0 to 1, 1 is the best match) ranks the result: it is then sorted by relevance and grouped in steps of 10%, shown as percentages.
  Set it on the app's own matches too (usually 1; without one it counts as 0), and scale a model's raw scores to 0-1: the app only cuts them.
- **Own search term** (`events.gallery.SearchManager.prepareQuery.after`): `similar:(red car)` arrives as one `any_text` search with that whole value, anywhere in the
  query tree (walk `list`). Replace it with `{type: SearchQueryTypes.media_paths, paths, negate}` (keep `negate`). It runs for every query, and on every request of a
  sharing's guest: return at once if the term is missing, and cache the lookup. Works in albums and sharings; not for the allow and block lists of users.
  Suggest the keyword in the search box too, from the `onInit` of a client module: `context.events.search.autoComplete.after(async ({input: [text], output}) => …)`,
  add `{value: 'similar:(', queryHint: 'similar:(', notSearchable: true}` to `output` if it starts with `text.current` (which is empty after a space). It runs on every key press.
- **Roles:** every route needs a `minRole` (`UserRoles` from `pigallery2-extension-kit/lib/common/entities/UserDTO`:
  LimitedGuest 1 = sharing link, Guest 2, User 3, Admin 4). `null` makes a JSON route public: only with a reason.
- **`when` only hides a button:** the server enforces `when.minRole`, but `when.media` and `when.metadata` are checked in the
  browser only. If the handler relies on them (e.g. photos only), it checks them again. The same action may be in several
  `placements` (an object: `{mediaTile: {show?}, lightbox: {smallScreen?, bigScreen?}, infoPanel: {after?}}` (`after`: a row of the info panel, e.g. `'keywords'`; default its top)): one handler serves all of them.
- **Folder or search buttons:** `target: 'gallery'` with `placements: {galleryNavbar: {views?}}` puts the button in the gallery navbar.
  Its `when` has only `minRole`, its form only `customFields`, no `invalidateDirectory`. The handler (`GalleryActionArgs`) runs once with
  `directory` (checked by the server) or `searchQuery` (from the browser: search only with `session`); a popup element gets `content`
  (`UIGalleryActionElementEnvironment`: the page's media, `directories` and `metaFiles`).
- **Input:** `data`, `body`, `query` and `params` come from the browser. Validate them. Never use a param as a file path:
  `extension.paths.resolveInside(folder, file)` returns `null` if it would leave `folder`.
- **Errors for users:** `throw new ExtensionError(status, message)` (kit). Plain JS without the kit:
  `throw Object.assign(new Error(message), {status, isExtensionError: true})`. Other errors become a generic 500.
- **Media routes:** one `*mediaPath` wildcard per path (`/rate/*mediaPath`, `/hls/*mediaPath/:file`), on get/post/put/delete,
  not on `use`. Paths use Express 5 syntax (`:id`, `*name`, `{optional}`), never `:id?` or regex.
- **Clean up:** the app removes everything registered through `extension` after `cleanUp`. Timers, child processes,
  watchers, open files and changes through `_app` are the extension's job in `cleanUp(extension)`.
- **Data lasts only in files:** the DB is a cache of the photo folder. Metadata saved with `repository.save()` is lost on
  the next rescan of the folder; own tables survive rescans but not a DB rebuild after an app upgrade. Data that must last
  goes into a file in the extension's own folder, e.g. `path.join(__dirname, 'data', ...)` (or an `.xmp` sidecar): an update keeps it, deleting the extension
  removes it. Never ship a `data/` folder in the zip, and close its files in `cleanUp`. Tell the user this when they save metadata.
- **Pictures:** to analyse a photo, read `gallery.getThumbnail(session, path, minSize)` (a path to a `.webp`, generated if missing), not the full photo.
  One after the other, in the background; never change or delete the file.
- **Weak server:** the server is a Raspberry Pi class device. Avoid loading whole tables, N+1 queries and heavy work per request;
  set `invalidateDirectory: false` on actions that don't change what the gallery shows. Keep SQL portable (SQLite and MySQL).
- **Browser code:** `template` is static; put user data in with `textContent`, never `innerHTML`. `tag` is a unique
  custom element name starting with the extension's name. Never send `extension.apiVersion` to the browser.
- **Sections** (`ui.addSection`, an own element in a fixed place: `placements: {gallery: {position, views}}`, or about one media
  `{infoPanel: {after}}`, `{lightbox: {position: 'caption'}}` and/or `{mediaTile: {show: 'hover' | 'always'}}`;
  or in the place of the media `{lightboxContent: {on}}` / `{mediaTileContent: {on}}`;
  never two of these kinds in one section: add two).
  The element implements `UIGallerySectionElement` or `UIMediaSectionElement`: `onInit` only keeps `environment.root`
  (and `place`), `onChange(data)` renders, also the first time. Its calls never overlap and get only the newest data,
  so an async `onChange` must finish (a hanging one freezes the element). Never keep data from an earlier call.
  Default `minRole` is `User` (no sharing links); in the gallery only `when.minRole` counts, in the info panel and the lightbox
  `when.media` / `metadata` / `fileExtensions` apply too. Under the caption it inherits white text with a shadow and fades with the controls: keep it small. For the photo's image use the environment's `thumbnailUrl`, never build app urls. It shows on every page of its
  views: keep it cheap, prefer the environment's `media` to a request per page.
- **Tile sections** (`mediaTile`): a layer as big as the tile, over the photo, one instance per tile near the screen (hundreds on a big screen).
  No request per tile in `onInit`/`onChange` (load shared data once, e.g. in a client module); stop videos and timers in `onDestroy`.
  Clicks go through the layer to the photo: give `pointer-events: auto` to the element's own buttons. `onChange` comes once per tile;
  a reloaded media gets a new element. `show: 'hover'` never shows on phones (a tap opens the photo): use `'always'` for them.
- **Media content** (`lightboxContent` / `mediaTileContent`, a `UIMediaContentElement`): shows the photo or video itself.
  `on: 'error'` when the app's own may work (only the browser knows what it can play), `'always'` only for what it never shows.
  Narrow it with `when` (`media`, `fileExtensions`): an `always` element that matches everything replaces every photo.
  Every media gets a new element; stop streams, requests and timers in `onDestroy` (next, previous and close remove it).
  Can't show it? Call `environment.giveUp()` (the next element or the app's own takes over), don't leave it blank.
  In the lightbox: call `environment.registerPlayer(video)` for a video, or the controls, Space and the slideshow can't drive it;
  start playing yourself. It gets no clicks (the controls are on top), so build no own controls. Fill the element (100% width and height).
- **Pages** (`ui.addPage({id, element, navLink?: {name, svgIcon?}, when?: {minRole}})`, a `UIPageElement` at `/ext/<extension folder>/<id>`):
  never change a page's `id` (or the extension's folder) between versions: it would be a new page with a new tab. The app adds the tab of `navLink` once;
  then it belongs to the admin (rename, remove, add again in the navbar settings), so never try to change it.
  Keep the state of the page in the url: `context.navigate(environment.path + '?year=2024')` calls `onChange({params})` on the same element
  (`sk`, `ln` and `p` are the app's own params). Load its data from own routes, and for big galleries in pages, never everything at once.
  `minRole` (default `User`) only hides the page: the routes check the role and the session themselves.
- **Urls:** never write `/pgapi/extension/...` yourself. Use `extension.RESTApi.url(path)` on the server and
  `context.api.url/getJson/postJson/mediaUrl/mediaPath` in the browser: the id in the url is the folder name,
  which the admin chooses.
- **Unicode:** paths, keywords and names may contain any characters. Encode url segments with `encodeURIComponent`
  (or use `context.api.mediaUrl/mediaPath` in the browser).

## Workflow

1. Clarify what should happen, for whom (which roles, sharing links too?), and where the data should live.
2. Start from the smallest thing that works (one `addAction` or one route), in the user's language (JS or TS).
3. To test: build if TypeScript, then press ↻ next to the extension on the admin page. It reads the folder again: code, `config.js`
   (saved values are kept) and missing npm dependencies; also a folder copied in while the app runs.
   If a saved value no longer fits `config.js`, all settings of the extension get their defaults, so give a setting a new name
   instead of a new type, and don't let its valid values depend on another setting.
   Still needs an app restart: an already loaded native npm package, code outside the folder (`npm link`, `file:`).
   Develop against a test copy of the gallery, not the real one, e.g.
   `node ./src/backend/index --config-path=/tmp/pg/config.json --Database-dbFolder=/tmp/pg` from the app folder,
   with the extension inside the app's `extensions` folder.
4. Read the server log (`docker logs <container>`): the app logs every action or route it skipped, with the reason,
   and every error the extension throws.
5. Before you finish, check: `minRole` on every route; sessions passed to `gallery`; inputs validated; `cleanUp` stops
   what `init` started; `engines.pigallery2` set in `package.json`; compiled `.js` present; a README that says what the
   extension does and what it stores where.

## Minimal example

```js
// extensions/favourite/server.js
module.exports.init = async (extension) => {
  extension.ui.addAction({
    id: 'mark-favourite',
    label: 'Mark as favourite',
    svgIcon: {items: '<polygon points="256,32 318,190 488,190 350,292 402,456 256,358 110,456 162,292 24,190 194,190"/>'},
    target: 'media',
    placements: {mediaTile: {}},
    when: {media: 'photo', metadata: [{field: 'keywords', comparator: '!contains', value: 'favourite'}]},
    action: {
      after: 'reloadContent',
      handler: async ({media, repository}) => {
        media.metadata.keywords = [...(media.metadata.keywords ?? []), 'favourite'];
        await repository.save(media);
      }
    }
  });
};
```

## Publishing

Public git repository with the compiled `.js`, then a row in
https://github.com/bpatrik/pigallery2/blob/master/extension/REPOSITORY.md (name, repo link, README link, zip download link).
