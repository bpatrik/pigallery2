# Extension reference

Everything an extension can do, with its rules. New to extensions? Start with [Your first extension](first-extension.md)
and the pictures in [How an extension fits in](index.md#how-an-extension-fits-in).
The same is in the code comments of the [extension kit](#typescript-and-the-extension-kit), so your editor shows it too.

Your extension was written for 3.x? See [Update an extension from 3.x to 4.0](migrate-to-4.md).

## At a glance

`init(extension)` gets the extension object. Its members:

| Member | What it does | Section |
|---|---|---|
| `ui.addAction()` | A button (or badge) on the photos or in the gallery navbar, with an optional popup; its handler runs on the server. | [UI actions](#ui-actions-extensionuiaddaction) |
| `ui.addSection()` | Your own element in a fixed place of the app, e.g. a text above the folders of the gallery, or a badge on the photos of the grid. It can also show a photo or video itself, in the place of the app's, e.g. a video the browser can't play. | [Sections](#sections-extensionuiaddsection) |
| `ui.addPage()` | Your own page in the app, with its own url and a tab in the navbar, e.g. a timeline. | [Pages](#pages-extensionuiaddpage) |
| `ui.addClientModule()`, `addClientElement()`, `addClientAssets()` | Your own code and files in the browser, e.g. your own popup. | [Client code](#client-code-extensionuiaddclientmodule-and-addclientelement) |
| `RESTApi.get/post/put/delete/use`, `RESTApi.url` | Your own urls under `/pgapi/extension/<extensionId>/`, and the full url of one of them. | [REST API](#rest-api-extensionrestapi) |
| `gallery` | Media, folders, persons and albums, only what the user may see. | [Gallery data](#gallery-data-extensiongallery) |
| `events.gallery.*` | `before`/`after` hooks around the app's own steps (scanning, metadata, thumbnails, covers, ...). | [Events](#events-extensionevents) |
| `db` | Your own database tables. | [Database](#database-extensiondb) |
| `config` | The settings of your extension (from `config.js`). | [Settings](#settings-configjs) |
| `messengers` | New ways to send photos (e.g. for the *Top pick* job). | [Other APIs](#other-apis) |
| `jobs` | Your own jobs, which the admin can start and schedule, e.g. to work on every photo. | [Jobs](#jobs-extensionjobs) |
| `Logger`, `paths` | The app's log and folders. | [Other APIs](#other-apis) |
| `extensionId`, `extensionName`, `apiVersion` | Who you are, and which app version you run on. | [Lifecycle](#lifecycle), [Supported app versions](#supported-app-versions) |
| `_app` | DANGEROUS: the app's internals, without any checks. | [Other APIs](#other-apis) |

The smallest extension is one `server.js` in its own folder in the extensions folder
(see [Installing extensions](index.md#installing-extensions)):

```js
// extensions/hello/server.js
module.exports.init = async (extension) => {
  extension.ui.addAction({
    id: 'hello',
    label: 'Say hello',
    svgIcon: {items: '<circle cx="256" cy="256" r="200"/>'},
    target: 'media',
    placements: {mediaTile: {}},
    action: {
      form: {customFields: [{id: 'name', label: 'Your name', type: 'string', required: true}]},
      handler: async ({media, data}) => {
        extension.Logger.info(`${data.customFields.name} says hello to ${media.name}`);
      }
    }
  });
};
```

Load it with the reload button (↻) next to the extension on the admin page, or restart the app.
The app logs why it skipped anything you got wrong, e.g. `Skipping action hello: placements must be an object with at least one of mediaTile, lightbox, infoPanel, e.g. {mediaTile: {}}`.

## Project setup

Plain JavaScript is fine for small extensions. For anything larger, TypeScript with the extension kit gives you the types of the whole API.

### Files

```
extensions/myextension/
  server.js       <- required: exports init (and optionally cleanUp)
  config.js       <- optional: the settings of the extension
  package.json    <- the app versions it supports; extra npm packages
```

- The folder name is the extension's id (`extension.extensionId`): its key in the settings and the first segment of its urls
  (`/pgapi/extension/<extensionId>/`). It may contain any character a folder name can; urls encode it.
  Renaming the folder changes the urls and starts the extension with new settings.
  The name shown in logs comes from `package.json`, or the folder name without one.
- If a package of `dependencies` in `package.json` is missing from `node_modules` or doesn't fit its version range,
  the app runs `npm install --omit=dev` before loading the extension (also on reload ↻). Otherwise it doesn't, so it never deletes
  the dev dependencies (TypeScript, type packages) of your development copy. Dev dependencies are not installed on the server.
- The app loads `server.js` with `require()`, so it must be CommonJS.

### Supported app versions

Declare the app versions your extension supports in its `package.json`, as a [semver range](https://github.com/npm/node-semver#ranges):

```json
{
  "name": "my-extension",
  "engines": {
    "pigallery2": ">=4.0.0-0 <5"
  }
}
```

- The app checks it every time it loads the extension (at startup and on restart), before `npm install`.
  On another app version, it doesn't load the extension and logs why. The admin sees this in the settings of the extension
  and can turn on "Load on any app version" to load it anyway (it loads when the settings are saved).
- Prerelease builds (e.g. `4.1.0-edge`, `4.0.0-rc`) match like any other version. Start the range with `-0`
  (`>=4.0.0-0`), so the prereleases of the first version (e.g. `4.0.0-edge`) match too.
- Without a range, the app loads the extension and logs that it declares none. An invalid range counts as not matching.
- `extension.apiVersion` is the app version the extension runs on (e.g. `4.1.0-edge`): the extension API is versioned
  with the app. Use it for a feature newer than the lowest version of your range, e.g.
  `if (semver.gte(extension.apiVersion, '4.1.0-0')) { ... }`. Don't send it to the browser: only admins may learn the app version.

### TypeScript and the extension kit

```
npm install pigallery2-extension-kit --save
npm install typescript --save-dev
```

The kit version follows the app version: use the kit of the app version you develop for.

The [sample extension](https://github.com/bpatrik/pigallery2-sample-extension) has a working `package.json` and `tsconfig.json` to start from.
The important compiler options: `"module": "nodenext"` (emits CommonJS), and `experimentalDecorators` / `emitDecoratorMetadata`
if you use TypeORM tables or typeconfig settings.

You compile `server.ts` to `server.js` yourself (`npx tsc`): the app does not do it.

### Imports

Node looks for a package in the `node_modules` folder of your extension, then in those of every folder above it.
The app's packages are found because the extensions folder is inside the app's folder (the default `extensions`, and
`/app/data/config/extensions` in Docker): an extensions folder outside of it breaks every import of an app package.
That includes `tslib`, which TypeScript's `importHelpers` option imports. So:

- **Packages of the app** (e.g. `typeorm`, `express`): import them as usual.
- **Your own packages, and the kit**: import them with a relative `./node_modules/` path.

```ts
import {ExtensionError, IExtensionObject, MediaActionArgs, UIFormData} from './node_modules/pigallery2-extension-kit';
// types that the kit's root doesn't export are in its lib/ folder (a copy of the app's src/ folder)
import {UserRoles} from './node_modules/pigallery2-extension-kit/lib/common/entities/UserDTO';
import * as _ from './node_modules/lodash';
import {Column, Entity, PrimaryGeneratedColumn} from 'typeorm';
```

Imports that are only used as types disappear from the compiled `server.js`. `ExtensionError` is a class, so it stays:
with TypeScript the kit is also a runtime dependency (keep it in `dependencies`).

## Lifecycle

```ts
export const init = async (extension: IExtensionObject<MyConfig>): Promise<void> => {
  // register everything here
};

export const cleanUp = async (extension: IExtensionObject<MyConfig>): Promise<void> => {
  // optional: undo what init did outside of the extension object
};
```

- The app calls `init` on start and when the extension is installed or switched on. It calls `cleanUp` when the
  extension is reloaded (then `init` again), switched off or deleted, and when the app restarts its services.
- **What the app cleans up:** everything you register through the extension object (`ui`, `RESTApi`, `events`, `messengers`, `jobs`,
  the entity classes of `db.setExtensionTables`; the tables and their rows stay). It removes them after your `cleanUp`,
  so `cleanUp` can still use them. Only a running job stops before it.
- **What you clean up:** everything your extension creates itself, e.g. timers, child processes (ffmpeg), fetches, open files
  and changes through `_app`. Otherwise they keep running after a reload, next to those of the new code.
- If `init` throws, the app logs it, calls `cleanUp` (so be ready for a half-done `init`) and removes what `init` registered.
  On start, the other extensions still load; on reload, install or switching it on, the admin gets the error.
- If `cleanUp` throws, the app logs it and still removes everything you registered.
- **Reload (↻)** reads the extension's folder again: `server.js` and every file it requires, `config.js` (see [Settings](#settings-configjs)),
  the npm packages of `package.json` (installed if needed), and a folder that was copied into the extensions folder while the app runs.
  If `config.js` throws, the reload fails and the running version stays. Still needs an app restart:
    - a native npm package (one with a `.node` file) that is already loaded: Node.js can't load it twice;
    - code outside the extension's folder, e.g. a dependency linked with `npm link` or `file:`;
    - removing an extension table from the DB (`Extensions.cleanUpUnusedTables` drops it on start).
  Your browser code loads once per page: reload the browser page too.
- Registering through an extension object after its `cleanUp` (e.g. from a timer you didn't stop) is logged and skipped.
- `extension.extensionId` is the folder name, so it is unique; `extension.extensionName` is the name (two extensions may share it).

## Who sees what

Two things decide what a user may do and see:

- **Roles** (`UserRoles`): `LimitedGuest` (1, a sharing link), `Guest` (2), `User` (3), `Admin` (4), `Developer` (5).
  Every route and action has a lowest role (`minRole`).
- **What the user may see**: the media left after the user's allow and block lists (*Allowed/Blocked query* and
  *Allowed/Blocked directories* in the settings) and, for a sharing link, the shared folder or search.
  The app calls this the user's *projection*.

The app hands you an `ExtensionSession` (`session`) with every request. Pass it to `extension.gallery`, which only
returns what that user may see. The handlers of UI actions and media routes get media that are already checked.

!!! warning
    Some APIs skip these checks and are marked DANGEROUS in the typings: `extension._app`, `db.getSQLConnection()`,
    `db._getAllTables()`, `RESTApi.*.rawMiddleware()`, `gallery.systemSession()` and public routes (`minRole: null`).
    Use them only for data that every allowed user may see, or check the access yourself.

!!! note
    The DB is a cache of the photo folder. Changes you save to the media (`repository.save()`) are lost on the next
    reindexing of the folder. Your own tables survive reindexing, but a DB rebuild (e.g. after an upgrade that changes
    the DB) drops every table and keeps only the users. Data that must last belongs in a [file](#data-that-must-last),
    or next to the photo (e.g. an `.xmp` sidecar that the indexer reads).

## UI actions: `extension.ui.addAction()`

An action is a button on the media tiles of the gallery, in the lightbox (the full-size view) or in its info panel.
The app draws it, opens the popup, sends the request, checks the role and what the user may see, calls your handler
once per media, and refreshes the folder. A button about the whole folder or search is a [gallery action](#buttons-in-the-gallery-navbar-target-gallery).

```ts
extension.ui.addAction({
  id: 'add-keyword',                   // unique within the extension: letters, digits, - and _
  label: 'Add keyword',                // tooltip, screen-reader label, popup header
  svgIcon: {viewBox: '0 0 512 512', items: '<path d="..."/>'}, // e.g. from fontawesome.com; viewBox defaults to '0 0 512 512'
  target: 'media',
  placements: {                       // where the button shows, and how: see below
    mediaTile: {show: 'hover'},        // on the tiles, on hover
    lightbox: {smallScreen: 'menu', bigScreen: 'topBar'} // in the lightbox: in its ☰ menu on a phone, else in its top bar
  },
  when: {media: 'photo'},              // optional, see below
  action: {                            // without it, the button is only an indicator (not clickable)
    form: {
      header: 'Add a keyword',
      body: 'The keyword is lost on the next reindexing.',
      submitLabel: 'Add',
      fields: ['keywords'],            // existing metadata of the media, editable in the popup
      customFields: [{id: 'keyword', label: 'Keyword', type: 'string', required: true, keepValue: true}]
    },
    after: 'reloadContent',            // 'none' (default), 'reloadContent' or 'reloadSite'
    handler: async ({media, data, user, session, repository}) => {
      media.metadata.keywords = [...(media.metadata.keywords ?? []), String(data.customFields?.keyword)];
      await repository.save(media);
    }
  }
});
```

### Where a button shows: `placements`

An object with one key per place, and that place's options as its value (`{}` for the defaults); the button shows nowhere else.
One handler and one route serve all of them.

| Place | Where | Options | `when` is checked against |
|---|---|---|---|
| `mediaTile` | An icon on the tile in the grid. | `show`: `'hover'` (default) only while the mouse is over the tile, so not on phones; `'always'` all the time, e.g. a badge. | The media of the tile. |
| `lightbox` | An icon in the top bar of the lightbox, or an item with icon and label in its ☰ menu. | `smallScreen`: on small screens (below 768px, e.g. phones), `'menu'` (default) or `'topBar'`. `bigScreen`: on bigger ones, `'topBar'` (default) or `'menu'`. | The media shown, again on next and previous. |
| `infoPanel` | A button with icon and label in the lightbox's info panel (key `i`): at its top, or after one of its rows. | `after`: the row it comes after, e.g. `'keywords'` for a button that edits them; default: at the top. The rows from top to bottom: `title`, `folder` (only on a search), `file`, `livePhoto`, `date`, `video`, `camera`, `rating`, `keywords` (and faces), `location`, `map`. A media without that row (e.g. no camera data) shows the button after the closest row above it. | The media shown, again on next and previous. |

E.g. `{mediaTile: {show: 'always'}, lightbox: {smallScreen: 'topBar'}}` is a badge that never hides.

A place the app doesn't know (e.g. of a later version) is logged and dropped; the action needs at least one it knows.
While a popup is open in the lightbox, the slideshow pauses; it goes on when the popup closes. Full screen stays on.

`after: 'reloadContent'` with the lightbox open: it stays on the same media and shows its new data (and buttons).
If the media is not in the content anymore, it shows the next one (the last one, if it was the last); if nothing is left, it closes.

### When a button shows: `when`

| Key | Meaning |
|---|---|
| `minRole` | The lowest role that sees and runs it. Default: `User` for clickable actions, `LimitedGuest` for indicators. |
| `media` | `'photo'` or `'video'`: only on that kind of media. |
| `metadata` | A list of filters that must all match, e.g. `[{field: 'rating', comparator: '>=', value: 4}]`. `field` is a path in the metadata (`cameraData.model`, `keywords`, ...); comparators: `>=`, `<=`, `==`, `contains`, `!contains`. |
| `fileExtensions` | Only media with one of these file extensions, without the dot and in any case, e.g. `['mkv', 'avi']`. Handy for a file type your extension adds to the index itself (`events.gallery.DiskManager.scanDirectory`). |

The browser only gets the actions that the user's role may see (never your handler), and gets them again after login and logout.
`media`, `metadata` and `fileExtensions` only hide the button: the server checks the role and that the user may see the media, so check the rest in your handler.

### The popup: `action.form`

Without a `form` (or an `element`, see below), a click runs the handler right away. With a form, the popup shows:

- `fields`: existing metadata of the media, with their own inputs: text and numbers, one input per property for
  `cameraData`, `positionData` and `size`, and one per item for `keywords` and `faces` (keywords can be added and removed;
  faces keep their region on the photo, so they can only be renamed).
- `customFields`: your own `string`, `number` or `boolean` fields, with `defaultValue`, `required` (a boolean must be checked),
  and `keepValue` (remember the last value for the next popup of the same action, e.g. to tag many photos).

### Your own popup: `action.element`

When the form is not enough (tag pills, suggestions, your own checks), show your own element instead:
a client element: a JavaScript module whose default export is a class that implements `ExtensionElement`.

```ts
// server.ts
const tagEditor = extension.ui.addClientElement('client/tag-editor.mjs');  // see "Client code"
extension.ui.addAction({
  id: 'tags',
  label: 'Edit tags',
  svgIcon: {items: '<path d="..."/>'},
  target: 'media',
  placements: {mediaTile: {}},
  action: {
    element: tagEditor,                                   // instead of `form`: what addClientElement returned
    after: 'reloadContent',
    handler: async ({media, data, repository}: MediaActionArgs<{ tags: string[] }>) => {
      media.metadata.keywords = data.tags.map(String);    // data comes from the browser: check it
      await repository.save(media);
    }
  }
});
```

```ts
// client/tag-editor.mts (built to .mjs)
import type {ExtensionClientContext, ExtensionElement, UIActionElementEnvironment} from 'pigallery2-extension-kit';

type Tags = { tags: string[] };

export default class TagEditor implements ExtensionElement<UIActionElementEnvironment<Tags>> {
  readonly tag = 'myext-tag-editor';                      // the element's name in the page, e.g. for themes
  readonly template = '<input><button type="button">Save</button><p class="error"></p>';
  readonly styles = new URL('./assets/tag-editor.css', import.meta.url);   // or CSS text

  onInit(context: ExtensionClientContext, ui: UIActionElementEnvironment<Tags>): void {
    const input = ui.root.querySelector('input')!;
    input.value = (ui.items[0].metadata.keywords ?? []).join(', ');
    ui.root.querySelector('button')!.onclick = async () => {
      try {
        await ui.submit({tags: input.value.split(',').map(t => t.trim())});
      } catch (e) {
        ui.root.querySelector('.error')!.textContent = (e as Error).message;   // e.g. the message of your ExtensionError
      }
    };
  }
}
```

The app shows the popup frame (header and close button) with your element in it. For every popup it creates a new instance of your class,
adds an element named `tag` with your `styles` and `template` in its Shadow DOM, then calls `onInit(context, ui)`:
`context` is the shared context of your extension (see below), `ui` what the popup gives your element:

| Member | What it is |
|---|---|
| `root` | The Shadow DOM of your element, with your `template` and `styles` already in it. |
| `items` | The media (`MediaDTO`) the action runs on. Always a list; one item from a media tile. |
| `submit(data)` | Posts `data` to the action's route: the same role and access checks as the form, then your handler gets it as `data`. On success the app runs `after` and closes the popup. On an error the popup stays open and shows the message, and the promise rejects with it. |
| `close()` | Closes the popup without running the action. |

The shared context (`ExtensionClientContext`), the same for every module and element of your extension, lets them talk to your own routes and to the app:

| Member | What it is |
|---|---|
| `apiVersion` | `1`. It only grows when a member changes in a way that breaks existing modules. |
| `extensionId` | The id of your extension. |
| `user` | `{name, role}` of who uses the app right now (a sharing link is a `LimitedGuest`), or `null`. Your routes get the full user from the session. |
| `locale` | The language of the app, e.g. `'en'` or `'pt-BR'`. |
| `t(text)` | Picks the text for the app's language from `{en: 'Add a tag', de: 'Tag hinzufügen'}`: the locale, then its language (`pt`), then `en`, then the first one. A plain string comes back as it is. |
| `api.getJson(path, query?)`, `api.postJson(path, body?)` | Call your extension's routes (`extension.RESTApi`), relative to them: `api.getJson('/suggest', {q})` calls `/pgapi/extension/<extensionId>/suggest`. They resolve with the route's result and reject with the server's error message. |
| `api.url(path)` | The url of one of your routes, e.g. for an `<img src>` or `fetch()`. |
| `api.mediaUrl(path, media, ...segments)`, `api.mediaPath(path, media, ...segments)` | The url (for an `<img src>` or `<video src>`) or the path (for `getJson` and `postJson`) of one of your media routes. `path` is the part of the route before `*mediaPath` with its params filled in, `media` a media of the app (e.g. one of `items`) or its path, and `segments` the params after `*mediaPath`, one string each. Every segment is encoded. For the route `/hls/*mediaPath/:file`: `api.mediaUrl('/hls', items[0], 'index.m3u8')`; for `/info/:size/*mediaPath`: `api.getJson(api.mediaPath('/info/300', items[0]))`. |
| `navigate(path)` | Opens a page of the app, e.g. `navigate('/search/' + encodeURIComponent(query))`: a path that starts with `/`, without the app's base url. Any other url is rejected. |
| `toast.success/info/warning/error(text)` | Shows a message in the corner of the app, like the app's own ones. |
| `events.search.autoComplete` | `before`/`after` hooks around the suggestions of the search box, like `extension.events` on the server. See [Suggesting your search term](#suggesting-your-search-term). |

`api` is a convenience, not a sandbox: your module runs in the app with the rights of the user. Check every request on the server,
with the route's `minRole` and `extension.gallery` for media.

- `onInit` may be async; if it throws or rejects, the popup says that this part could not be loaded, and the error is in the browser console.
  `onDestroy()` (optional) runs when the popup closes. The popup also closes when another page opens (e.g. after `context.navigate()`).
- `template` is static markup. Set user data in `onInit` with `textContent`, never with `innerHTML`.
- Your `styles` only apply inside your element, and the app's CSS doesn't reach in. Bootstrap's CSS variables (`--bs-body-color`, ...)
  do, so your popup can follow the light or dark theme. A `styles` url must be in a declared assets folder (see "Client files").
- `tag` must be a valid custom element name (lowercase, with a `-`) and unique across all extensions: start it with your extension's name,
  not with `app-` (the app's own elements use it). If the name is invalid, the element fails.
  It is only a name (e.g. for themes): don't define it as a custom element yourself.
- A library that builds custom elements (Lit, ...) still works: define your element in the file and put its tag into the `template`.
- `element` and `form` can't be used together (TypeScript rejects it; at runtime the action is logged and skipped). `element` must be what
  `addClientElement()` returned, for an element whose `minRole` the action's users reach; otherwise the action is logged and skipped.

### Client code: `extension.ui.addClientModule()` and `addClientElement()`

```ts
extension.ui.addClientModule('client/start.mjs');                                          // runs on every page, for User and above
const tagEditor = extension.ui.addClientElement('client/tag-editor.mjs');                  // loaded at first use
extension.ui.addClientElement('client/guest-popup.mjs', {minRole: UserRoles.LimitedGuest}); // also for sharing links
```

Both are JavaScript ES modules (`.js` or `.mjs`) inside your extension folder whose default export is a class.
Like Angular's services and components, there are two kinds, and a file is only one of them:

- A **client element** (`addClientElement`, the class implements `ExtensionElement`): something the app shows, e.g. your popup (see above).
  The app loads it the first time it is needed (e.g. the first click on the action whose `element` it is, or a page with its section)
  and creates a new instance for every use; an element that nothing uses never loads. Where its data changes (e.g. a section, when another folder opens),
  the same instance gets the new data through `onChange(data)`.
- A **client module** (`addClientModule`, the class implements `ExtensionModule`): code without its own UI. The app loads it
  when the app starts, creates it once per page and calls `onInit(context)` (it may be async):

```ts
// client/start.mts
import type {ExtensionClientContext, ExtensionModule} from 'pigallery2-extension-kit';

export default class Start implements ExtensionModule {
  onInit(context: ExtensionClientContext): void {
    console.log(`Hello ${context.user?.name}`);
  }
}
```

- A client module loads on every page after the login (never on the login page, and only for users with at least `minRole`), so keep it small.
- Code that ran can't be unloaded: when a user with another role logs in after the app loaded any extension code,
  the app reloads the page, so they get the modules of their role. A logout, or a login with the same role, doesn't reload:
  `context.user` is always the current user, so read it when you need it rather than keeping it from `onInit`.
- A module or element that fails to load (or whose `onInit` fails) is logged in the browser console, and admins get one notification per page.
  Only that extension's parts are missing; the rest of the app keeps working.

- Only the declared files (and asset folders, see below) are served, nothing else of your extension folder (`server.js`, `config.js`, `node_modules`, ...),
  and only to logged-in users with at least `minRole` (default `User`, so sharing links don't get them). Don't put secrets in them.
- The browser can't resolve bare imports like `import 'lit'`: bundle the module into one file
  (e.g. `esbuild client/index.ts --bundle --format=esm --outfile=client/index.js`), or serve the library's
  ES module build as assets (see below) and import it with a relative URL.
- After you update your extension, users get the new version on the next page reload.
- The file is served at `/pgapi/extension/<extensionId>/ui/files/<path>`.

### Client files: `extension.ui.addClientAssets()`

Everything else your modules and elements need (CSS, images, fonts, code-split chunks, a library's build) goes in a folder that you declare:

```ts
extension.ui.addClientAssets('client/assets');                // for User and above
extension.ui.addClientAssets('node_modules/hls.js/dist');     // a library from your node_modules
extension.ui.addClientAssets('client/guest', {minRole: UserRoles.LimitedGuest}); // also for sharing links
```

The URLs mirror your extension folder, so a module reaches these files with URLs relative to itself:

```js
// client/index.js
import {formatTags} from './assets/tags.js';                              // a chunk or helper
import Hls from '../node_modules/hls.js/dist/hls.mjs';                    // a library's self-contained ES module build
const logoUrl = new URL('./assets/logo.png', import.meta.url).href;      // e.g. for an <img src>
```

- Every file inside the folder is served, also in its subfolders, but no dotfiles (e.g. `.env`). Keep secrets out of it.
- The extension folder itself and `node_modules` as a whole can't be declared: declare the folder of the library you need.
  A library's file only works in the browser if it doesn't import other packages by name.
- Like modules, the files go only to logged-in users with at least `minRole` (default `User`). The browser revalidates them
  with their ETag, so it gets a changed file on the next page load.

`server.ts` compiles to CommonJS, but client modules are ES modules, so give them their own `client/tsconfig.json`
(`"module": "ES2022"`, `"lib": ["ES2022", "DOM"]`) and build both: `"build": "tsc && tsc -p client"`.
The kit has the types: `ExtensionModule` and `ExtensionElement<E>` for the default export
(with `UIActionElementEnvironment<D>`, your popup's `onInit` gets its `ui` and `submit()` takes what your handler expects),
`ExtensionClientContext`, `ExtensionElementEnvironment` and `LocalizedText`.
The app's e2e extension (`test/playwright/fixtures/extensions/e2e-ui`) is a complete example in TypeScript.

### The handler

`handler` gets one object (`MediaActionArgs`):

| Key | What it is |
|---|---|
| `media` | The media (a TypeORM `MediaEntity`), loaded and checked against what the user may see. |
| `data.fields` | The `fields` of the form, typed: strings, numbers, objects (`CameraMetadata`, ...) and lists. A number the user cleared is `null`. |
| `data.customFields` | Your custom fields by `id`. With your own popup (`action.element`), `data` is whatever it submitted. |
| `user`, `session` | Who clicked; pass `session` to `extension.gallery`. |
| `repository` | Saves or deletes media, only ones the user may see (see below). |

`data` comes from the browser: check it before you save it.

- Throw an `ExtensionError` to show a message in the popup (it stays open): `throw new ExtensionError(400, 'No album name')`.
  Any other error is logged and the user sees a generic error.
  Without the kit (plain JavaScript), an error with `status` and `isExtensionError: true` works the same:
  `throw Object.assign(new Error('No album name'), {status: 400, isExtensionError: true})`.
- The folder of the media is refreshed after the handler, once per folder. Set `action.invalidateDirectory: false` if your
  action doesn't change anything that the gallery shows: refreshing costs time on a slow server.
- The route that runs the action is `POST /pgapi/extension/<extensionId>/ui/action/<id>` with `{items: [<media paths>], data}`.
  You don't need to call it yourself.

### Buttons in the gallery navbar: `target: 'gallery'`

With `target: 'gallery'`, the button is about the folder or search that is open, not about one media.
It shows in the gallery navbar (the bar above the folders and photos, with the breadcrumb), left of the app's own buttons (zip download, all subfolders, filters).
It has the same `id`, `label`, `svgIcon`, indicator, popup (`form` or `element`) and `after` as a media action, with these differences:

| | Media action | Gallery action |
|---|---|---|
| `placements` | `mediaTile`, `lightbox`, `infoPanel` | `galleryNavbar`, with `views`: the pages it shows on, `'root'` (the start page), `'folder'` and `'search'`; default: all of them. |
| `when` | `minRole`, `media`, `metadata`, `fileExtensions` | Only `minRole` (default: `User`, or `LimitedGuest` for an indicator). |
| `form` | `fields` and `customFields` | Only `customFields`: `fields` are the metadata of one media. |
| The handler gets | `MediaActionArgs`, once per media | `GalleryActionArgs`, once per click |
| Your popup element gets | `UIActionElementEnvironment`: `items` | `UIGalleryActionElementEnvironment`: `content`, the page that is open |
| `invalidateDirectory` | Refreshes the folders of the media (default) | Not there: only writes through `repository` refresh their folders. |

```ts
extension.ui.addAction({
  id: 'reindex',
  label: 'Index this folder again',
  svgIcon: {items: '<path d="..."/>'},
  target: 'gallery',
  placements: {galleryNavbar: {views: ['root', 'folder']}},  // not on a search
  when: {minRole: UserRoles.Admin},
  action: {
    after: 'reloadContent',
    handler: async ({directory}: GalleryActionArgs) => {
      // DANGEROUS: an internal API, see "Other APIs"
      await extension._app.objectManagers.IndexingManager.indexDirectory(directory!, true);
    }
  }
});
```

The handler gets (`GalleryActionArgs`) `directory`: the open folder relative to the media folder, with `/` separators
(`''` on the start page), or `searchQuery`: the open search; the other one is `null`. The server checks that the user may open
the folder; a `searchQuery` comes from the browser, so only search through `extension.gallery` with `session`.
`data`, `user`, `session` and `repository` are the same as for a media action.

A popup element (`action.element`) gets `content` (`UIGallerySectionData`, the same that a [gallery section](#sections-extensionuiaddsection) gets):
`view`, `directory`, `searchQuery`, and what the page lists: `media`, `directories` (the sub-folders, or the folders a search found)
and `metaFiles` (e.g. `.gpx` and `.md` files). It is the app's own data: read it, don't change it.
The element may also do its work in the browser only, e.g. with your own routes through `context.api`, and `close()` the popup
without submitting it.

The route is the same as a media action's, with `{directory, data}` or `{searchQuery, data}`.

## Sections: `extension.ui.addSection()`

A section shows your own client element (see [Client code](#client-code-extensionuiaddclientmodule-and-addclientelement))
in a fixed place of the app, e.g. an "about" text or a keyword cloud above the folders of the gallery, or a rating on the photos of the grid.
The app creates it when the page shows and `when` matches, and gives it the new data when something else opens.
A section is either in the gallery, about one media (in the lightbox, its info panel and/or on the tiles of the grid),
or [shows the media itself](#in-the-place-of-the-media-lightboxcontent-and-mediatilecontent) (in the lightbox and/or on the tiles):
their elements get different data or environments, so one section can't be in two of them. For several, add several sections.

```ts
// server.ts
const folderInfo = extension.ui.addClientElement('client/folder-info.mjs');
extension.ui.addSection({
  id: 'folder-info',                   // unique among your sections: letters, digits, - and _
  element: folderInfo,                 // what addClientElement returned
  placements: {gallery: {position: 'aboveFolders', views: ['root', 'folder']}}, // see below
  when: {minRole: UserRoles.User}      // optional; User is the default, so sharing links don't see it
});
```

```ts
// client/folder-info.mts (built to .mjs)
import type {
  ExtensionClientContext, UIGallerySectionData, UIGallerySectionElement, UIGallerySectionEnvironment
} from 'pigallery2-extension-kit';

export default class FolderInfo implements UIGallerySectionElement {
  readonly tag = 'myext-folder-info';
  readonly template = '<p class="info"></p>';
  readonly styles = 'p { margin: 0; }';
  private root!: ShadowRoot;

  // once: keep the root (and the context, if you need it)
  onInit(context: ExtensionClientContext, environment: UIGallerySectionEnvironment): void {
    this.root = environment.root;
  }

  // the page to show: right after onInit, then again for another folder or search, or a reload of the open one
  onChange(page: UIGallerySectionData): void {
    const where = page.view === 'search' ? 'This search' : page.directory === '' ? 'The start page' : page.directory;
    this.root.querySelector('.info')!.textContent = `${where} has ${page.media.length} photos and videos`;
  }
}
```

### Where a section shows: `placements`

An object with one key per place, and that place's options as its value (`{}` for the defaults); the section shows nowhere else.
A place the app doesn't know (e.g. of a later version) is logged and dropped; the section needs at least one it knows.

| Place | Where | Options | `onChange` gets |
|---|---|---|---|
| `gallery` | On the page of a folder or a search. | `position`: `'aboveFolders'` (default) at the top, above the sub-folders; `'belowFolders'` below the sub-folders, above the blog and the map; `'abovePhotos'` right above the photos. `views`: the pages that show it, from `'root'` (the start page), `'folder'` (any other folder) and `'search'`; default all of them. | `UIGallerySectionData`, see below. |
| `infoPanel` | In the lightbox's info panel (key `i`): at its top, or after one of its rows. | `after`: the row it comes after, as for an action's [`infoPanel`](#where-a-button-shows-placements), e.g. `'camera'`; default: at the top. In one place the buttons come first, then the sections. | `UIMediaSectionData`, see below. |
| `lightbox` | In the lightbox, under the text of the caption at the bottom left. | `position`: `'caption'` (default, and for now the only one). It fades with the controls (unless the user keeps the captions on, key `c`), and inherits the caption's white text and its shadow: keep it small, one or two lines. | `UIMediaSectionData`, see below. |
| `mediaTile` | On the tiles of the grid: a layer as big as the tile, over the photo. See [On the tiles](#on-the-tiles-of-the-grid-mediatile). | `show`: `'hover'` (default) only while the mouse is over the tile or it has the focus, so not on phones; `'always'` on every tile, e.g. a badge. `position`: `'cover'` (default, and for now the only one). | `UIMediaSectionData` of the tile's media, once. |
| `lightboxContent` | In the lightbox, in the place of the photo or video. See [In the place of the media](#in-the-place-of-the-media-lightboxcontent-and-mediatilecontent). | `on` (required): `'always'` instead of the app's own, or `'error'` only if the browser can't show the app's. | `UIMediaSectionData`, once per element. |
| `mediaTileContent` | On the tiles of the grid, in the place of the thumbnail. | `on`, as for `lightboxContent`; `'error'`: the server couldn't make the thumbnail. | `UIMediaSectionData` of the tile's media, once. |

Several sections in one place show one under the other, in the order of the extensions and their `addSection` calls.

What the `onChange` of a gallery section gets (`UIGallerySectionData`):

| Member | What it is |
|---|---|
| `view` | `'root'`, `'folder'` or `'search'`. |
| `directory` | The open folder, relative to the media folder with `/` separators, e.g. `'2024/trip'`; `''` on the start page, `null` on a search. The same path that `extension.gallery.getDirectory()` takes. |
| `searchQuery` | The open search, `null` on a folder. |
| `media` | The media of the folder (not of its sub-folders) or of the search, as the server sent them, before the user's filters. |
| `directories` | The sub-folders of the folder (not deeper ones), or the folders the search found. The path of one is its `path` followed by its `name`. |
| `metaFiles` | The other files of the folder or the search that the app reads, e.g. `.gpx` tracks, `.md` notes and `.pg2conf` settings. |

What the `onChange` of a section in the lightbox, its info panel or on a tile gets (`UIMediaSectionData`); in the lightbox it changes on next and previous, and when the photo reloads (e.g. after an action):

| Member | What it is |
|---|---|
| `media` | The media the lightbox or the tile shows. |
| `thumbnailUrl` | The url of a small thumbnail of the media (also of a video), e.g. for an `<img>` or to read its colours in a canvas. On a tile, the one of the tile's size, so the browser usually has it already. Use it as it is: the app built it, also with a base url. |

```ts
extension.ui.addSection({
  id: 'lens-info',
  element: extension.ui.addClientElement('client/lens-info.mjs'),  // a UIMediaSectionElement
  placements: {infoPanel: {after: 'camera'}},
  when: {media: 'photo'}                                              // checked again on next and previous
});

// under the caption: e.g. "Taken 11 years ago"
extension.ui.addSection({
  id: 'taken',
  element: extension.ui.addClientElement('client/taken.mjs'),
  placements: {lightbox: {position: 'caption'}}
});
```

#### On the tiles of the grid: `mediaTile`

A tile section is a layer as big as the tile, over the photo, e.g. a rating badge, or a video preview while the mouse is over it.
The app's own parts of the tile stay above it: the buttons of actions (top left), the video and live photo indicators (top right)
and the info bar (bottom, on hover). Place your content in the layer with CSS; what overflows the tile is cut off.

- **Clicks go through it:** a click on the layer opens the photo, like a click on the photo. Give `pointer-events: auto` to your
  own clickable parts (buttons, links, inputs): a click there is yours, and the photo doesn't open.
- **One element per tile, only near the screen:** the grid only renders the tiles on and near the screen, so a big folder
  has a few dozen to a few hundred of them, never one per photo. With `show: 'always'` the element is created when its tile
  comes near the screen and removed when the tile scrolls away. With `show: 'hover'` it is created when the mouse enters the tile
  (or the tile gets the focus) and removed shortly after it leaves. A phone has no hover: a tap opens the photo, so use `'always'` there.
- **`onChange` once:** the element gets the tile's media once. A reload that changes the media (e.g. after an action) draws the tile again,
  with a new element (`onInit` and `onChange` again).
- **Keep it light:** every tile has its own instance. Don't send a request per tile from `onInit` or `onChange` for data that
  one request could load for all of them (e.g. load it once in a [client module](#client-code-extensionuiaddclientmodule-and-addclientelement)),
  and stop what you started (a video download, a timer) in `onDestroy`.
- `environment.place` is `'mediaTile'`: one element can also be in the info panel and draw a bigger version there.

```ts
// server.ts: stars on every rated photo, and a preview while the mouse is over a video
extension.ui.addSection({
  id: 'rating-badge',
  element: extension.ui.addClientElement('client/rating-badge.mjs'),
  placements: {mediaTile: {show: 'always'}},
  when: {media: 'photo', metadata: [{field: 'rating', comparator: '>=', value: 1}]}  // checked per tile
});
extension.ui.addSection({
  id: 'video-preview',
  element: extension.ui.addClientElement('client/video-preview.mjs'),
  placements: {mediaTile: {show: 'hover'}},
  when: {media: 'video'}
});
```

```ts
// client/rating-badge.mts (built to .mjs)
import type {
  ExtensionClientContext, PhotoMetadata, UIMediaSectionData, UIMediaSectionElement, UIMediaSectionEnvironment
} from 'pigallery2-extension-kit';

export default class RatingBadge implements UIMediaSectionElement {
  readonly tag = 'myext-rating-badge';
  readonly template = '<span class="stars"></span>';
  // the layer is as big as the tile: put the badge into its bottom left corner
  readonly styles = '.stars { position: absolute; left: 6px; bottom: 6px; color: gold; text-shadow: 0 0 3px #000; }';
  private root!: ShadowRoot;

  onInit(context: ExtensionClientContext, environment: UIMediaSectionEnvironment): void {
    this.root = environment.root;
  }

  onChange({media}: UIMediaSectionData): void {
    this.root.querySelector('.stars')!.textContent = '★'.repeat((media.metadata as PhotoMetadata).rating ?? 0);
  }
}
```

#### In the place of the media: `lightboxContent` and `mediaTileContent`

Your element shows the photo or video itself, in the place of the app's: in the lightbox (`lightboxContent`), on the tiles of the grid
(`mediaTileContent`), or both with one element (its `environment.place` tells which). E.g. a player for a video format the browser can't play
(stream it through a [media route](#rest-api-extensionrestapi) with `mediaRawResponse` and `context.api.mediaUrl()`), or a viewer for a file type your
extension adds to the index. Its element implements `UIMediaContentElement`.

- `on: 'always'`: the app doesn't load its own photo, video or thumbnail at all; `on: 'error'`: the app tries first, and gives the media
  to your element only if the browser can't show it (a video it can't play, also one that breaks while playing; a photo or thumbnail that doesn't load).
  Only the browser knows what it can play (the same file plays in one browser and not in another), so prefer `'error'` when the app's own may work.
- The order when several elements (also of other extensions) match a media with their `when`: the `always` ones, the app's own,
  then the `error` ones, and at last the app's own error (e.g. "Error during loading the video."). Each in the order of the extensions and their sections.
- Your element can't show it (e.g. its stream failed)? Call `environment.giveUp()`: the app removes it and the next one gets the media.
  A failing element (it can't be loaded, or its `onInit` or `onChange` throws) gives up too.
- Every media gets a new element: `onChange` gets it once. It is removed on next and previous, when the lightbox closes or the tile scrolls away:
  stop everything it started (a stream, a timer) in `onDestroy`. In the lightbox it is created once the opening animation ended.
- In the lightbox the app's controls stay on top of it: they keep the clicks, swipes and keys, so your element gets no clicks.
  For a video, call `environment.registerPlayer(video)` with your `<video>`: the controls then drive it like the app's own
  (play and pause, also with a click and Space, the progress bar, the volume, the loop setting) and the slideshow waits until it ended.
  Start playing yourself, like the app's video does. A photo it shows can't be zoomed.
- Fill your element (`:host {display: block; width: 100%; height: 100%}`); the app's thumbnail stays below it until you cover it.
  On a tile a click on it opens the lightbox, and the app's own parts of the tile (buttons, indicators, sections) stay above it.
  Like a tile section, every tile on and near the screen has its own element: keep it light.

```ts
// server.ts: in the lightbox, only for the videos the browser can't play, and only for the formats it can convert
extension.ui.addSection({
  id: 'stream',
  element: extension.ui.addClientElement('client/stream-player.mjs'),
  placements: {lightboxContent: {on: 'error'}},
  when: {media: 'video', fileExtensions: ['mkv', 'avi']}
});
```

```ts
// client/stream-player.mts
import type {
  ExtensionClientContext, UIMediaContentElement, UIMediaContentEnvironment, UIMediaSectionData
} from 'pigallery2-extension-kit';

export default class StreamPlayer implements UIMediaContentElement {
  readonly tag = 'stream-player';
  readonly template = '<video playsinline></video>';
  readonly styles = ':host, video {display: block; width: 100%; height: 100%; object-fit: contain}';
  private environment!: UIMediaContentEnvironment;
  private api!: ExtensionClientContext['api'];

  onInit(context: ExtensionClientContext, environment: UIMediaContentEnvironment): void {
    this.environment = environment;
    this.api = context.api;
  }

  onChange({media}: UIMediaSectionData): void {
    const video = this.environment.root.querySelector('video')!;
    video.onerror = () => this.environment.giveUp();
    video.src = this.api.mediaUrl('/stream', media);
    this.environment.registerPlayer(video);
    video.play().catch(() => undefined); // autoplay may be blocked: the controls still work
  }

  onDestroy(): void {
    // stop the stream
    const video = this.environment.root.querySelector('video')!;
    video.removeAttribute('src');
    video.load();
  }
}
```

### When a section shows: `when`

Like an action's [`when`](#when-a-button-shows-when), but `minRole` defaults to `User`, so sharing links don't see a section unless you set
`minRole: UserRoles.LimitedGuest` (its element needs that `minRole` too). `media`, `metadata` and `fileExtensions` are about one media:
in the lightbox and its info panel they apply, checked again on next and previous (a section that stops matching is removed), and on each tile.
The gallery shows many, so there only `minRole` counts (the app logs a warning if a section is only in the gallery and sets them anyway).

### Its element

- The element implements `UIGallerySectionElement` in the gallery, `UIMediaSectionElement` in the lightbox, its info panel and on the tiles,
  `UIMediaContentElement` in the place of the media.
  Its `styles`, `template` and `tag` work as in a popup (see above).
- `onInit(context, environment)` runs once: `environment` has its `root` and its `place` (`'gallery'`, `'infoPanel'`, `'lightbox'`, `'mediaTile'`,
  `'lightboxContent'` or `'mediaTileContent'`, e.g. to style it smaller under the caption). Keep the `root`; don't render data here.
- `onChange(data)` gets the data to show: right after `onInit`, then on the same element with every change (another folder or search,
  the next photo, or a reload of the open one, e.g. after an action). Render everything here.
- The calls never overlap: the next `onChange` waits until the previous one (and its promise) is done, and gets only the newest data.
  So an `onChange` that loads something may be slow; one that never finishes stops the updates of its element (only of its own).
- `onDestroy()` runs when the page doesn't show it anymore (e.g. a view it isn't in, or another page of the app).
- A section that fails (its module can't be loaded, or its `onInit` or `onChange` throws) leaves its place empty until the next data:
  the error is in the browser console, and admins get one notification per page if the module failed to load.
- Keys typed into a text field of your element (`input`, `textarea`, `select`, an editable element) are its own:
  the lightbox doesn't page or close on them.
- Keep it light: it shows on every page of its views, and the server is often a Raspberry Pi. If it needs data, prefer
  `media` (already in the browser) to a request per page.
- The app gives it the full width of the page and some space below. Long text wraps; a wider element scrolls inside its own place.
  On a tile it gets the tile, see [On the tiles](#on-the-tiles-of-the-grid-mediatile).

## Pages: `extension.ui.addPage()`

A page shows your own client element (see [Client code](#client-code-extensionuiaddclientmodule-and-addclientelement)) below the navbar,
at its own url: `/ext/<extension folder>/<page id>`. Links to it work also after a reload, and after a login.

```ts
// server.ts
extension.ui.addPage({
  id: 'years',                                         // unique among your pages: letters, digits, - and _
  element: extension.ui.addClientElement('client/years.mjs'),
  navLink: {                                           // optional: adds a tab to the navbar
    name: {en: 'Years', de: 'Jahre'},
    svgIcon: {items: '<path d="..."/>'}                // optional: its icon in the menu of a phone
  },
  when: {minRole: UserRoles.User}                      // optional; User is the default, so sharing links don't get it
});
// the data of the page: only what the user may see (countPhotos: your own function)
extension.RESTApi.get.jsonResponse(['/years/:year'], UserRoles.User, async ({params, session}) =>
  countPhotos(extension, session, Number(params.year)));
```

```ts
// client/years.mts (built to .mjs)
import type {ExtensionClientContext, UIPageData, UIPageElement, UIPageEnvironment} from 'pigallery2-extension-kit';

export default class Years implements UIPageElement {
  readonly tag = 'myext-years';
  readonly template = '<h2></h2><p></p><button type="button">Previous year</button>';
  private context!: ExtensionClientContext;
  private root!: ShadowRoot;
  private year = 0;

  // once: keep the context and the root, and add the listeners
  onInit(context: ExtensionClientContext, environment: UIPageEnvironment): void {
    this.context = context;
    this.root = environment.root;
    // the year is in the url: this calls onChange with the new one, on the same element
    this.root.querySelector('button')!.onclick = () => context.navigate(`${environment.path}?year=${this.year - 1}`);
  }

  // the params of the url: right after onInit, then every time they change (also with the back button)
  async onChange({params}: UIPageData): Promise<void> {
    this.year = Number(params.get('year') ?? new Date().getFullYear());
    this.root.querySelector('h2')!.textContent = String(this.year);
    const count = await this.context.api.getJson<number>('/years/' + this.year);
    this.root.querySelector('p')!.textContent = `${count} photos`;
  }
}
```

- **Keep the state of the page in the url** (`?year=2024`), so a reload, the back button and a shared link bring it back.
  The names `sk`, `ln` and `p` are the app's own: your page doesn't get them.
- The element gets no media. Ask for its data on your own [routes](#rest-api-extensionrestapi), and for a big gallery in pages
  (e.g. a year or 100 photos at a time), not everything at once: the server is often a Raspberry Pi.
- `onChange` calls never overlap, as in a [section](#its-element). `onDestroy()` runs when the user leaves the page.
- If the element fails, the page shows an error, and the navbar keeps working. The error is in the browser console.
- A user without the `minRole` gets the app's "Page not found", as for a page that doesn't exist. The page's element needs a `minRole` that is
  not higher than the page's. It only hides the page: your routes check the role and the session themselves.
- A wrong page (e.g. an id that is used already) is logged and skipped.

### Its tab

The app adds the tab of a new page once, at the end of the navbar, when the extension loads. From then on it belongs to the admin, who can rename it,
remove it and add it again in the navbar settings (*Gallery* → *Navigation bar* → *Links*, link type *Extension page*). An update or a restart doesn't change it.

- The app remembers the page by the extension's folder and the page's `id`. **Keep the `id` the same between versions**: a page with a new `id`, or an
  extension in a renamed folder, is a new page with a new tab, and the old tab stays in the settings as missing.
- The tab shows your `navLink.name` until the admin renames it. The name is also the title of the browser tab. Keep it short: a long one is cut.
- On a phone the tabs are in the navbar's menu, with icons: yours is `navLink.svgIcon` (the same format as an [action's](#ui-actions-extensionuiaddaction)),
  a puzzle piece without it. On a bigger screen the tabs have no icons.
- Only users who may open the page see its tab. While the extension is off, the tab is hidden and comes back with it; deleting the extension on the admin page removes it.
- If the tab is the first link of the navbar, the page is the start page of the app for the users who may open it.

## REST API: `extension.RESTApi`

Routes live under `/pgapi/extension/<extensionId>/`. Don't write these urls yourself: they change with the folder name and the app's url settings.
On the server, `extension.RESTApi.url('/stats')` gives the full url of a route (with the public url of the app, if set),
e.g. for a link in a message or a callback url for another service; in the browser, use `context.api`.
Admins find where the urls of an extension start on its card in the settings.

Every method (`get`, `post`, `put`, `delete`, `use`) offers:

```ts
// JSON response: the return value is sent back
// GET /pgapi/extension/<extensionId>/stats?folder=2024/trip
extension.RESTApi.get.jsonResponse(['/stats'], UserRoles.User, async ({params, query, body, user, session}) => {
  const dir = await extension.gallery.getDirectory(session, String(query.folder ?? ''));
  return {photos: dir.media.length};
});

// a media route: *mediaPath is the media path, checked like UI actions
// POST /pgapi/extension/<extensionId>/rate/2024/trip/photo.jpg
extension.RESTApi.post.mediaJsonResponse(['/rate/*mediaPath'], UserRoles.User, false, async ({media, body, repository}) => {
  media.metadata.rating = 5;
  await repository.save(media);
});

// also on GET, with params around the media path
// GET /pgapi/extension/<extensionId>/info/300/2024/trip/photo.jpg
extension.RESTApi.get.mediaJsonResponse(['/info/:size/*mediaPath'], UserRoles.LimitedGuest, false, ({media, params}) => {
  return {name: media.name, size: params.size};
});

// a raw media route streams a file, so a link, an <img> or a <video> can point at it
// GET /pgapi/extension/<extensionId>/original/2024/trip/photo.jpg
extension.RESTApi.get.mediaRawResponse(['/original/*mediaPath'], UserRoles.User, ({fullPath, res}) => {
  res.sendFile(fullPath); // Range, ETag and Last-Modified included
});

// GET /pgapi/extension/<extensionId>/hls/2024/trip/video.mp4/seg1.ts
extension.RESTApi.get.mediaRawResponse(['/hls/*mediaPath/:file'], UserRoles.LimitedGuest, ({media, params, res}) => {
  // your own files: keep them inside your folder
  const segment = extension.paths.resolveInside(path.join(cacheFolder, String(media.id)), params.file);
  if (!segment) {
    throw new ExtensionError(404, 'Not found');
  }
  res.sendFile(segment);
});
```

- `minRole` is required. `null` makes a `jsonResponse` route public (no login, no user, no session).
- A media route (`mediaJsonResponse`) needs one `*mediaPath` wildcard in every path: the media path, relative to the media folder,
  encoded like the app's own media urls (every segment with `encodeURIComponent`). The callback only runs if the user may see the media
  (404 otherwise, also for a missing media) and gets it as `media`; its return value is sent back (`'ok'` if it returns nothing).
  Other params may come before or after it (`/thumb/:size/*mediaPath`, `/hls/*mediaPath/:file`), but no other wildcard.
  Each of them is one path segment: `.`, `..` and values with `/`, `\` or a NUL get a 404. Still, never use a param as a file path
  without your own check. Media routes don't work on `use`. Before 4.0, the media path was `body.media`: such a route is logged and skipped.
- A raw media route (`mediaRawResponse`) checks the media the same way, then the callback answers through `res` and must end the response.
  It gets `fullPath`, the media file inside the media folder, and `req` and `res` of Express. The response is `private, no-cache`
  (the browser revalidates it with the ETag) unless you set your own `Cache-Control`. An error before anything was sent is answered
  like in a JSON route; after that the connection is cut, so the browser doesn't keep a half file.
  DANGEROUS: only the media is checked. A file you serve besides it (a converted video, a segment) is up to you:
  `extension.paths.resolveInside(folder, file)` returns its path, or `null` if it would leave `folder`.
- `rawMiddleware(paths, minRole, (req, res, next) => ...)` gives you a plain Express middleware, e.g. to send a file. DANGEROUS: only the role is checked.
- Paths use the Express 5 syntax: `:name` for a parameter, `*name` for a wildcard, `{...}` for an optional part.
  The TypeScript types reject the Express 4 syntax (`:id?`, regex parameters).
- Errors work like in UI actions: throw an `ExtensionError` for a status and message (a 401 logs the user out in the app).

## Gallery data: `extension.gallery`

All methods take the `session` of the request and only return what that user may see
(an `ExtensionError` 404 for a missing or hidden item).

| Method | Returns |
|---|---|
| `getMedia(session, path)` | One media by its path relative to the media folder, e.g. `2024/trip/photo.jpg`. |
| `getMediaList(session, paths)` | Media by path, in the same order (at most 1000). |
| `getThumbnail(session, path, minSize?)` | The absolute path of a photo's or video's thumbnail (`.webp`), generated if it is missing. See below. |
| `getDirectory(session, path)` | A folder with its media and sub-folders, as the user sees it (`''` for the root). |
| `getPersons(session)` | The persons with a face the user may see, with their face count. |
| `getAlbums(session)` | The albums the user may see. |
| `getSession(context)` | The `session` for these methods, from the one that an [event](#events-extensionevents) handler gets. |
| `getMediaRepository(session)` | A repository: `find(where, {skip, take})`, `save(media)`, `delete(media)`. |

The repository only touches media the user may see. `save` writes the `metadata` of existing media (persons follow
`metadata.faces`), `delete` removes media from the DB only (the next indexing adds them back).
Every call takes at most 1000 media and fails as a whole if one of them is hidden or missing.

`getThumbnail` is for work on the picture itself, e.g. analysing it: a thumbnail is much faster to read than the photo.
`minSize` is the shorter side you need in pixels; you get the smallest of the app's thumbnail sizes (320, 540, 1080 and 2160 by default)
that is big enough, or the biggest one. Generating one is slow on a small server, so do it in the background, one after the other.
The file belongs to the app: only read it. The app doesn't generate it again when the photo changes under the same name.

Background work that no user started (e.g. a scheduled job, or an event handler that tags every new photo) has no request
and so no session. `extension.gallery.systemSession()` gives it one that sees every media, folder, person and album:
the user `system` (id 0, Admin), without allow or block lists.

```ts
const session = extension.gallery.systemSession();
const repository = extension.gallery.getMediaRepository(session);
const favourites = await repository.find({metadata: {rating: 5}}, {take: 100});
```

!!! warning
    DANGEROUS: never use the system session to answer a request or to send data to a client: it would show the user
    media they may not see. Use the `session` of the request there.

## Events: `extension.events`

Events let you change what the app's own steps get or return. Each has a `before` and an `after` hook:

```ts
// before: gets the input (as a list), returns it (changed or not)
extension.events.gallery.MetadataLoader.loadPhotoMetadata.before(async (input, event) => {
  return input;
  // or skip the app's own step: set event.stopPropagation = true and return the output instead
});

// after: gets the input and the output, returns the output
extension.events.gallery.MetadataLoader.loadPhotoMetadata.after(async ({input, output}) => {
  output.caption = (output.caption ?? '') + ' (checked)';
  return output;
});
```

| Event | Runs when |
|---|---|
| `MetadataLoader.loadPhotoMetadata`, `loadVideoMetadata` | Reading the metadata of a file during indexing. |
| `DiskManager.scanDirectory`, `excludeDir` | Scanning a folder, deciding whether a folder is skipped. |
| `IndexingManager.directoryIndexed` | A folder was indexed and is saved, see [below](#working-on-new-photos). |
| `ImageRenderer.render` | Rendering a thumbnail or photo. |
| `VideoConverter.convert` | Converting a video. |
| `CoverManager.getCoverForDirectory`, `getCoverForAlbum` | Picking the cover of a folder or album. |
| `ProjectedCacheManager.getCacheForDirectory`, `invalidateDirectoryCache` | Reading and clearing the per-user folder caches. |
| `SearchManager.prepareQuery` | Every query before it runs, e.g. to add your own search term, see [below](#adding-your-own-search-term). |
| `SearchManager.search` | Running a search for the search page or the zip of its result, see [below](#adding-photos-to-a-search). |
| `AlbumManager.deleteAlbum` | Deleting an album (input: its id). `before` still finds the album in the DB, `after` only runs if it was deleted, e.g. to clean up what your extension stored for it. |

All of them are under `extension.events.gallery`. Indexing events only run while indexing: reindex (or reset the DB) to see their effect.

Where these steps run when a folder is opened: see [the diagram](index.md#changing-what-the-app-does-events).

### Working on new photos

`IndexingManager.directoryIndexed` tells you about every folder that was read again, after it is in the DB. Use it to work on the photos
in the background, e.g. to analyse their thumbnails:

```ts
extension.events.gallery.IndexingManager.directoryIndexed.after(async ({input}) => {
  const [dir] = input;
  for (const media of dir.media) {
    // your own: skips the photos it knows with this size and date, works on the others later, one after the other
    queue.add(path.posix.join(dir.path, dir.name, media.name), media.metadata.fileSize, media.metadata.creationDate);
  }
});
```

- The next folder waits for your handler, so only queue the work, don't await it. Stop the queue in `cleanUp`.
- Every photo of the folder is in the list, not only the new ones: remember what you did, and skip it.
- The app only indexes folders that changed. For the photos that were there before your extension, add a [job](#jobs-extensionjobs)
  that does the missing ones; it also catches up on what your handler missed (e.g. while the app was off).
- An error in your handler is only logged: the folder is already saved.

### Adding photos to a search

The `after` hook of `SearchManager.search` can add photos to the result, e.g. ones that look like the searched text:

```ts
extension.events.gallery.SearchManager.search.after(async ({input, output}) => {
  try {
    const [context, query] = input;
    const scores = await findSimilar(query); // your own: a Map of photo id -> score (0 to 1), at most 1000
    const found = new Set(output.media.map(m => m.id));
    const repository = extension.gallery.getMediaRepository(extension.gallery.getSession(context));
    const media = await repository.find({id: In([...scores.keys()].filter(id => !found.has(id)))}); // In: from typeorm
    output.media.forEach(m => m.relevance = 1); // the app's own matches are 100%
    media.forEach(m => m.relevance = scores.get(m.id));
    output.media.push(...media);
  } catch (e) {
    extension.Logger.error('Similar photos failed', e); // the user still gets the normal result
  }
  return output;
});
```

- The app doesn't check the added media again. `extension.gallery.getSession(context)` turns the first input of the event into
  the `session` of the user who searches: load the media with it, never with `systemSession()`.
- Set `relevance` to rank the result, see [below](#ranking-a-search-relevance). Leave it out if you only add a few photos.
- `query` is the parsed search, not the typed text: `dog on the beach` is an `AND` of four `any_text` queries.
- The user waits for your handler, and an error in it fails the search: catch your own errors.
- The count and cover of albums, the random link and the *Top pick* job don't run this event: they only see the app's own matches.

### Adding your own search term

With `SearchManager.prepareQuery` your extension can have a search term of its own, e.g. `similar:(red car)`. The app reads a keyword
it doesn't know as one `any_text` search with the whole term as its value. Replace it with the photos you found:

```ts
const replaceTerm = async (query: SearchQueryDTO): Promise<SearchQueryDTO> => {
  if ('list' in query) { // AND, OR, some-of
    const q = query as SearchListQuery;
    q.list = await Promise.all(q.list.map(replaceTerm));
    return q;
  }
  const {type, value, negate} = query as TextSearch;
  const term = type === SearchQueryTypes.any_text && /^similar:[("]?(.*?)[)"]?$/.exec(value);
  if (!term) {
    return query; // not yours
  }
  const paths = await findSimilar(term[1]); // your own, cached: e.g. ['2024/Trip/IMG_1.jpg']
  return {type: SearchQueryTypes.media_paths, paths, negate} as MediaPathsSearch;
};
extension.events.gallery.SearchManager.prepareQuery.after(({output}) => replaceTerm(output));
```

- It is part of the app's own query: `similar:(red car) and rating:5` works, and so do albums, sharings, the zip download, the random link and *Top pick*.
  The app applies what the user may see on top.
- Paths are relative to the media folder. Tens of thousands are fine; an empty list matches nothing. Keep `negate`.
- **Be fast.** It runs for every query, and for the guest of a shared `similar:…` search on every request, e.g. every thumbnail. Return at once
  if your term is not in the query, and cache what you look up.
- The guest of a sharing sees what your extension finds now, not what it found when the link was made. If your extension fails, they get an error; if it is off, they see nothing.
  Don't share a negated term (`any-text!:(similar:(red car))`): with your extension off, the app searches for photos without that text, and the guest sees those.
- The app keeps the count and cover of albums until photos change, so they can be behind your data. The same goes for the folders that the guest of
  a sharing sees: the count and the name of the cover can be old, the photos themselves are not.
- Don't use the term in the allow and block lists of users: without your extension a block list would hide nothing.

#### Suggesting your search term

The app doesn't know your keyword, so it doesn't suggest it, and a typo is only a text search without results. Suggest it in the search box,
from a [client module](#client-code-extensionuiaddclientmodule-and-addclientelement):

```ts
// client/start.mts, added with extension.ui.addClientModule('client/start.mjs')
export default class Start implements ExtensionModule {
  onInit(context: ExtensionClientContext): void {
    context.events.search.autoComplete.after(async ({input: [text], output}) =>
      text.current && 'similar:('.startsWith(text.current)
        ? [...output, {value: 'similar:(', queryHint: 'similar:(', notSearchable: true}]
        : output);
  }
}
```

- It works like the [events](#events-extensionevents) of the server, with a `before` and an `after` hook. The handlers stay until the page reloads.
- `text.current` is the word at the cursor (empty after a space), `text.prev` the one before it.
- `output` has the search keywords of the app that fit. The matches of the server (persons, folders, ...) come later, and the app adds them to the list.
- `value` is what the list shows, `queryHint` what replaces the typed word. Picking an item searches at once; with `notSearchable` it only fills in
  the text, so the user can type on.
- It runs on every key press and the suggestions wait for it: answer fast. An error drops the suggestions and is logged in the browser console.
- Only the search box has it, not the query builder.

#### Ranking a search: `relevance`

Only an extension knows how well a photo matches, the app's own search doesn't. Tell it with `media.relevance`,
a decimal number from 0 (no match) to 1 (the best match). It needs no DB column or setting: it is only part of this one result.

As soon as one photo of the result has a `relevance`, the user gets:

- **Sorting by relevance**, the best match first; photos with the same relevance are sorted by date.
- **Groups of 10%**, shown as percentages: 0.83 is in the group *80% - 90%*. No groups if the admin switched off the default grouping of searches.
- *relevance* in the sorting and grouping menu, so another choice is still possible. Other searches don't offer it.

Good to know:

- Give every photo a value, also the app's own matches in `output.media` (usually 1). A photo without one counts as 0 and comes last.
- The app cuts values outside of 0 to 1 to the closest end, it doesn't scale them. The user reads the value as a percentage, so spread your scores
  over the whole range. The raw scores of an AI model are often close together, e.g. between 0.2 and 0.35 for CLIP:
  `relevance = (score - 0.2) / (0.35 - 0.2)`.
- Leave out weak matches instead of sending them with a low value.

## Database: `extension.db`

```ts
@Entity()
class NoteEntity {
  @PrimaryGeneratedColumn({unsigned: true}) id!: number;
  @Column() text!: string;
}

await extension.db.setExtensionTables([NoteEntity]);
const conn = await extension.db.getSQLConnection();
await conn.getRepository(NoteEntity).save({text: 'hello'});
```

- Your tables survive reindexing, but not a DB rebuild (see [below](#data-that-must-last)).
  Tables that no extension uses any more are dropped on start (`Extensions.cleanUpUnusedTables`).
- Keep your queries portable: the app runs on SQLite and MySQL/MariaDB.
- `getSQLConnection()` can read every table. DANGEROUS for the app's tables: use `extension.gallery` for media.

### Data that must last

A DB rebuild (e.g. after an upgrade of the app) drops the tables of `setExtensionTables` too. Keep data that must last, or that is slow to create again, in a file
in your own folder, e.g. `path.join(__dirname, 'data', 'notes.json')` or an SQLite file `data/notes.db` (create the `data` folder if it is missing):

- An update from the repository keeps it: the new files are copied over the old ones. So never put a `data` folder into your zip.
- Deleting the extension deletes it too, so nothing is left behind. Close the files in `cleanUp`: Windows can't delete an open file.
- In Docker it is in the `config` volume, with the settings.
- Someone who updates by hand must copy the new files over the old ones, not replace the folder: say so in your README.

## Settings: `config.js`

Settings use [typeconfig](https://github.com/bpatrik/typeconfig). Put the class in `config.ts` (compiled to `config.js`),
and import only packages of the app there: it is loaded before your packages are installed.

```ts
import {SubConfigClass} from 'typeconfig/src/decorators/class/SubConfigClass';
import {ConfigProperty} from 'typeconfig/src/decorators/property/ConfigPropoerty';

@SubConfigClass({softReadonly: true})
export class MyConfig {
  @ConfigProperty({type: 'integer', tags: {name: 'Favourite number'}, description: 'Just a number.'})
  favouriteNumber: number = 42;
}

export const initConfig = (extension: { setConfigTemplate: (cfg: typeof MyConfig) => void }): void => {
  extension.setConfigTemplate(MyConfig);
};
```

The settings show up on the admin page under the extension. `extension.config.getConfig().favouriteNumber` returns the
current value; if you only read a setting in `init`, a change takes effect after a reload of the extension.

When you change `config.js`, reload the extension (↻) or restart the app: the admin's saved values are kept,
a new setting gets its default and a removed one is dropped from `config.json`. If one of the saved values doesn't fit any more
(e.g. another type, a removed enum value, out of a new `min`/`max`), **all settings of the extension get their defaults** (the server log says why).
So prefer a new setting name over a new type, and don't make the valid values of a setting depend on another one:
the app sets them one by one, so it may reset valid values too.

## Jobs: `extension.jobs`

`addMediaJob` adds a job that goes through all photos and videos of the gallery, one after the other. E.g. one that does what is still missing:

```ts
const pathOf = media => path.posix.join(media.directory.path, media.directory.name, media.name);

extension.jobs.addMediaJob<{model: string}>({
  name: 'Similarity vectors',
  description: 'Analyses the photos that have no vector yet.',
  media: 'photo', // or 'video'; leave it out for both
  config: [{id: 'model', name: 'Model', description: 'The model to use.', type: 'string', defaultValue: 'small'}],
  filter: async (batch, config) => {
    const known = await vectors.findKnown(batch.map(pathOf)); // your own: one lookup for the whole batch
    return batch.filter(m => !known.has(pathOf(m)));
  },
  process: async (media, config) => {
    const thumbnail = await extension.gallery.getThumbnail(extension.gallery.systemSession(), pathOf(media), 320);
    await vectors.save(pathOf(media), await analyse(thumbnail, config.model));
  }
});
```

The admin finds it in the settings under *Jobs* → *Add Job*, starts and stops it there, sees its progress, and can give it a schedule, e.g. after *Indexing*.
It never runs on its own.

- `filter` gets the next photos and videos in batches (1000 by default) and returns those that need work; the others count as skipped.
  Look up the whole batch at once: that is much faster than one by one in `process`.
- Keep your data by the path of the media, not by its `id`: the ids change when the app rebuilds its DB. Save the file size and date with it,
  to notice a changed photo.
- The media have their folder and metadata, but not their persons. The job sees the media of **all** users: keep that in mind when you show what it found.
- An error in `process` is logged, and the job goes on with the next media. An error in `filter` ends the job as failed, so check there what
  the job can't work without (e.g. a missing model).
- Await all work in `process`. The admin's *stop*, a reload or switching off the extension waits for the current media, then the job ends before your `cleanUp`
  (which waits 10 seconds at most).
- Only one job runs at a time. While yours takes hours, the others (e.g. the nightly *Indexing*) only start if **their** schedule has *Allow parallel run* on:
  tell your users.
- The schedules are saved with the `name` of the job: don't change it. They stay while your extension is off; the settings page then shows the job as missing.
  A name that is already used is logged and skipped.

## Other APIs

- `extension.messengers.addMessenger(name, config, {sendMedia})`: a new messenger, e.g. for the *Top pick* job to send photos with.
  A name that the app or another extension already uses (e.g. `Email`) is logged and skipped; adding one of your own names again replaces it.
- `extension.Logger`: `error`, `warn`, `info`, `debug`, `verbose`, `silly`; the lines are tagged with your extension.
- `extension.paths`: the app's folders (`ImageFolder`, `TempFolder`, `ExtensionFolder`, ...) and path helpers.
- `extension._app`: DANGEROUS. The app's Express app, managers and config, with no access checks. They change between
  versions without notice, and you have to undo your changes in `cleanUp`.

## Development tips

- **Edit loop:** compile, then press the reload button (↻) next to the extension on the admin page: no restart needed,
  also for a changed `config.js` or a new npm dependency (see [Lifecycle](#lifecycle) for what still needs one).
  Run the app against a throwaway config and DB while developing, so your real gallery isn't touched:
  `node ./src/backend/index --config-path=/tmp/pg/config.json --Database-dbFolder=/tmp/pg`, with your extension
  in the app's `extensions` folder (see [Imports](#imports) for why it must stay inside the app's folder).
- **Logs:** everything the app skipped (an invalid action, a route with a bad path) is in the server log, with the reason.
- **Errors in the browser:** only an `ExtensionError` message reaches the user. Log the details on the server.
- **AI agents:** the kit ships a skill for coding agents, see [Build with an AI agent](ai-agents.md).
- **Examples:** the [sample extension](https://github.com/bpatrik/pigallery2-sample-extension) (TypeScript, every API),
  and the app's e2e test extension `test/playwright/fixtures/extensions/e2e-ui` (TypeScript: a form action, an element popup, a client module, an indicator and a route).
- **Types:** the full API with comments is in
  [IExtension.ts](https://github.com/bpatrik/pigallery2/blob/master/src/backend/model/extension/IExtension.ts)
  and [IClientUIConfig.ts](https://github.com/bpatrik/pigallery2/blob/master/src/common/entities/extension/IClientUIConfig.ts).

## Publishing

1. Put the extension in a public git repository, **with the compiled `server.js`** (and `config.js`): the app doesn't compile it.
2. Add a row to [REPOSITORY.md](https://github.com/bpatrik/pigallery2/blob/master/extension/REPOSITORY.md) with the name,
   the repository link, the README link and a zip download link (e.g. GitHub's `archive/refs/heads/main.zip`).

The app reads the online version of that file, so a new extension shows up on every server without an app release.
When installing, it unpacks the zip into the extensions folder (a single top folder in the zip is removed) and runs `npm install --omit=dev`
if a dependency is missing.
