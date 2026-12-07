# Extensions

Extensions add features to PiGallery2 without changing the app. An extension can:

- add buttons to the photos and videos of the gallery, with a popup form (**UI actions**),
- add REST API endpoints,
- read and change the gallery data, always limited to what the user may see,
- hook into the app's own steps (reading metadata, scanning folders, rendering thumbnails, covers, ...),
- keep its own DB tables, settings and messengers.

An extension runs on the server, inside the app's Node.js process. It has no client code of its own yet:
its buttons and popups are drawn by the app from what the extension declares.

The [sample extension](https://github.com/bpatrik/pigallery2-sample-extension) uses almost every API on this page.
The feature's background is in [#743](https://github.com/bpatrik/pigallery2/issues/743) and [#1318](https://github.com/bpatrik/pigallery2/issues/1318).

## Using extensions

- Extensions live in the extensions folder (`Extensions.folder`, default `extensions`; in Docker `/app/data/config/extensions`),
  one sub-folder per extension.
- The admin page lists them under **Extensions**: you can install one from the [extension repository](https://github.com/bpatrik/pigallery2/blob/master/extension/REPOSITORY.md),
  enable or disable it, change its settings, reload or delete it.
- `Extensions.enabled` turns the whole extension system off.

!!! warning
    An extension runs with the full rights of the app. Only install extensions you trust.

## Quick start

Create a folder with a `server.js` file in the extensions folder:

```
extensions/
  hello/
    server.js
```

```js
// extensions/hello/server.js
module.exports.init = async (extension) => {
  extension.ui.addAction({
    id: 'hello',
    label: 'Say hello',
    svgIcon: {items: '<circle cx="256" cy="256" r="200"/>'},
    target: 'media',
    placements: ['mediaTile'],
    action: {
      form: {customFields: [{id: 'name', label: 'Your name', type: 'string', required: true}]},
      handler: async ({media, data}) => {
        extension.Logger.info(`${data.customFields.name} says hello to ${media.name}`);
      }
    }
  });
};
```

Restart the app (or press the reload button, ↻, next to the extension on the admin page). Every photo and video now has a button
when you hover it. Clicking it opens a popup with a *Your name* field, and **Execute** runs the handler on the server.
That's a complete extension: no build step, no `package.json`, no route or permission code.

Got a typo in an action? The app logs why it skipped it, e.g. `Skipping action hello: placements must be a non-empty list of mediaTile`.

## Project setup

Plain JavaScript is fine for small extensions. For anything larger, TypeScript with the extension kit gives you the types of the whole API.

### Files

```
extensions/myextension/
  server.js       <- required: exports init (and optionally cleanUp)
  config.js       <- optional: the settings of the extension
  package.json    <- the app versions it supports; extra npm packages
```

- The folder name is the extension's id in the settings. The name shown in logs comes from `package.json`, or the folder name without one.
- With a `package.json` but no `node_modules`, the app runs `npm install --omit=dev` before loading the extension.
  Dev dependencies (TypeScript, type packages) are not installed on the server.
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
- **What the app cleans up:** everything you register through the extension object (`ui`, `RESTApi`, `events`, `messengers`,
  the entity classes of `db.setExtensionTables`; the tables and their rows stay). It removes them after your `cleanUp`,
  so `cleanUp` can still use them.
- **What you clean up:** everything your extension creates itself, e.g. timers, child processes (ffmpeg), fetches, open files
  and changes through `_app`. Otherwise they keep running after a reload, next to those of the new code.
- If `init` throws, the app logs it, calls `cleanUp` (so be ready for a half-done `init`) and removes what `init` registered.
  On start, the other extensions still load; on reload, install or switching it on, the admin gets the error.
- If `cleanUp` throws, the app logs it and still removes everything you registered.
- Registering through an extension object after its `cleanUp` (e.g. from a timer you didn't stop) is logged and skipped.
- `extension.extensionId` is unique (a second extension with the same name gets a suffix); `extension.extensionName` is the name.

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
    `db._getAllTables()`, `RESTApi.*.rawMiddleware()` and public routes (`minRole: null`).
    Use them only for data that every allowed user may see, or check the access yourself.

!!! note
    The DB is a cache of the photo folder. Changes you save to the media (`repository.save()`) are lost on the next
    reindexing of the folder. Your own tables survive reindexing, but a DB rebuild (e.g. after an upgrade that changes
    the DB) drops every table and keeps only the users. Data that must last belongs in a file, or next to the photo
    (e.g. an `.xmp` sidecar that the indexer reads).

## UI actions: `extension.ui.addAction()`

An action is a button on the media tiles of the gallery. The app draws it, opens the popup, sends the request,
checks the role and what the user may see, calls your handler once per media, and refreshes the folder.

```ts
extension.ui.addAction({
  id: 'add-keyword',                   // unique within the extension: letters, digits, - and _
  label: 'Add keyword',                // tooltip, screen-reader label, popup header
  svgIcon: {viewBox: '0 0 512 512', items: '<path d="..."/>'}, // e.g. from fontawesome.com; viewBox defaults to '0 0 512 512'
  target: 'media',
  placements: ['mediaTile'],
  when: {media: 'photo'},              // optional, see below
  alwaysVisible: false,                // true: shown all the time, not only on hover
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

### When a button shows: `when`

| Key | Meaning |
|---|---|
| `minRole` | The lowest role that sees and runs it. Default: `User` for clickable actions, `LimitedGuest` for indicators. |
| `media` | `'photo'` or `'video'`: only on that kind of media. |
| `metadata` | A list of filters that must all match, e.g. `[{field: 'rating', comparator: '>=', value: 4}]`. `field` is a path in the metadata (`cameraData.model`, `keywords`, ...); comparators: `>=`, `<=`, `==`, `contains`, `!contains`. |

The browser only gets the actions that the user's role may see (never your handler), and gets them again after login and logout.

### The popup: `action.form`

Without a `form` (or an `element`, see below), a click runs the handler right away. With a form, the popup shows:

- `fields`: existing metadata of the media, with their own inputs: text and numbers, one input per property for
  `cameraData`, `positionData` and `size`, and one per item for `keywords` and `faces` (keywords can be added and removed;
  faces keep their region on the photo, so they can only be renamed).
- `customFields`: your own `string`, `number` or `boolean` fields, with `defaultValue`, `required` (a boolean must be checked),
  and `keepValue` (remember the last value for the next popup of the same action, e.g. to tag many photos).

### Your own popup: `action.element`

When the form is not enough (tag pills, suggestions, your own checks), show your own
[custom element](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_custom_elements) instead.
Write it in plain JavaScript, or with any library that builds custom elements (Lit, Svelte, Angular Elements, ...).

```ts
// server.ts
extension.ui.addClientModule('client/tag-editor.js');      // defines the element, see "Client modules"
extension.ui.addAction({
  id: 'tags',
  label: 'Edit tags',
  svgIcon: {items: '<path d="..."/>'},
  target: 'media',
  placements: ['mediaTile'],
  action: {
    element: 'myext-tag-editor',                          // instead of `form`
    after: 'reloadContent',
    handler: async ({media, data, repository}: MediaActionArgs<{ tags: string[] }>) => {
      media.metadata.keywords = data.tags.map(String);    // data comes from the browser: check it
      await repository.save(media);
    }
  }
});
```

```js
// client/tag-editor.js
class TagEditor extends HTMLElement {
  set context(ctx) {                    // a UIActionElementContext
    const root = this.shadowRoot ?? this.attachShadow({mode: 'open'});
    root.innerHTML = '<input><button type="button">Save</button><p class="error"></p>';
    const input = root.querySelector('input');
    input.value = (ctx.items[0].metadata.keywords ?? []).join(', ');
    root.querySelector('button').onclick = async () => {
      try {
        await ctx.submit({tags: input.value.split(',').map(t => t.trim())});
      } catch (e) {
        root.querySelector('.error').textContent = e.message;   // e.g. the message of your ExtensionError
      }
    };
  }
}
customElements.define('myext-tag-editor', TagEditor);
```

The app shows the popup frame (header and close button) with your element in it, and sets its `context` property:

| Member | What it is |
|---|---|
| `items` | The media (`MediaDTO`) the action runs on. Always a list; one item from a media tile. |
| `submit(data)` | Posts `data` to the action's route: the same role and access checks as the form, then your handler gets it as `data`. On success the app runs `after` and closes the popup. On an error the popup stays open and shows the message, and the promise rejects with it. |
| `close()` | Closes the popup without running the action. |
| `user`, `locale`, `t()`, `api`, `navigate()`, `toast`, ... | The shared context of every element, see below. `navigate()` also closes the popup once the new page is open. |

The shared context (`ExtensionClientContext`) lets your element talk to your own routes and to the app:

| Member | What it is |
|---|---|
| `apiVersion` | `1`. It only grows when a member changes in a way that breaks existing elements. |
| `extensionId` | The id of your extension. |
| `user` | `{id, name, role}` of who uses the app (a sharing link is a `LimitedGuest`), or `null`. |
| `locale` | The language of the app, e.g. `'en'` or `'pt-BR'`. |
| `t(text)` | Picks the text for the app's language from `{en: 'Add a tag', de: 'Tag hinzufügen'}`: the locale, then its language (`pt`), then `en`, then the first one. A plain string comes back as it is. |
| `api.getJson(path, query?)`, `api.postJson(path, body?)` | Call your extension's routes (`extension.RESTApi`), relative to them: `api.getJson('/suggest', {q})` calls `/pgapi/extension/<extensionId>/suggest`. They resolve with the route's result and reject with the server's error message. |
| `api.url(path)` | The url of one of your routes, e.g. for an `<img src>` or `fetch()`. |
| `navigate(path)` | Opens a page of the app, e.g. `navigate('/search/' + encodeURIComponent(query))`: a path that starts with `/`, without the app's base url. Any other url is rejected. |
| `toast.success/info/warning/error(text)` | Shows a message in the corner of the app, like the app's own ones. |

`api` is a convenience, not a sandbox: your module runs in the app with the rights of the user. Check every request on the server,
with the route's `minRole` and `extension.gallery` for media.

- The context is there before your element is connected; render from the `context` setter.
- Use Shadow DOM, so your CSS and the app's don't affect each other. Bootstrap's CSS variables (`--bs-body-color`, ...)
  pass into it, so your popup can follow the light or dark theme.
- Set user data with `textContent`, never `innerHTML`.
- `element` and `form` can't be used together (TypeScript rejects it; at runtime the action is logged and skipped). The tag must be a valid custom element name (lowercase, with a `-`)
  and unique across all extensions: prefix it with your extension's name. If two extensions define the same tag,
  the browser rejects the second definition, so that module fails.
- If the module fails to load, or doesn't define the element within 10 seconds, the popup says so and the error is in the browser console.

### Client modules: `extension.ui.addClientModule()`

```ts
extension.ui.addClientModule('client/tag-editor.js');                                  // for User and above
extension.ui.addClientModule('client/guest-popup.js', {minRole: UserRoles.LimitedGuest}); // also for sharing links
```

A client module is a JavaScript ES module (`.js` or `.mjs`) inside your extension folder. The app loads all modules of your
extension the first time one of your elements is needed, once per page.

- Only the declared files (and asset folders, see below) are served, nothing else of your extension folder (`server.js`, `config.js`, `node_modules`, ...),
  and only to logged-in users with at least `minRole` (default `User`, so sharing links don't get them).
  Give an element popup's action and its module the same `minRole`. Don't put secrets in them.
- The browser can't resolve bare imports like `import 'lit'`: bundle the module into one file
  (e.g. `esbuild client/index.ts --bundle --format=esm --outfile=client/index.js`), or serve the library's
  ES module build as assets (see below) and import it with a relative URL.
- After you update your extension, users get the new version on the next page reload.
- The module is served at `/pgapi/extension/<extensionId>/ui/files/<path>`.

### Client files: `extension.ui.addClientAssets()`

Everything else your modules need (CSS, images, fonts, code-split chunks, a library's build) goes in a folder that you declare:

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
const styleUrl = new URL('./assets/style.css', import.meta.url).href;    // e.g. for a <link rel="stylesheet"> in your Shadow DOM
```

- Every file inside the folder is served, also in its subfolders, but no dotfiles (e.g. `.env`). Keep secrets out of it.
- The extension folder itself and `node_modules` as a whole can't be declared: declare the folder of the library you need.
  A library's file only works in the browser if it doesn't import other packages by name.
- Like modules, the files go only to logged-in users with at least `minRole` (default `User`). The browser revalidates them
  with their ETag, so it gets a changed file on the next page load.

`server.ts` compiles to CommonJS, but client modules are ES modules, so give them their own `client/tsconfig.json`
(`"module": "ES2022"`, `"lib": ["ES2022", "DOM"]`) and build both: `"build": "tsc && tsc -p client"`.
The kit has the types of the context: `import type {UIActionElementContext, ExtensionClientContext, LocalizedText} from 'pigallery2-extension-kit';`.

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
- The folder of the media is refreshed after the handler, once per folder. Set `action.invalidateDirectory: false` if your
  action doesn't change anything that the gallery shows: refreshing costs time on a slow server.
- The route that runs the action is `POST /pgapi/extension/<extensionId>/ui/action/<id>` with `{items: [<media paths>], data}`.
  You don't need to call it yourself.

## REST API: `extension.RESTApi`

Routes live under `/pgapi/extension/<extensionId>/`. Every method (`get`, `post`, `put`, `delete`, `use`) offers:

```ts
// JSON response: the return value is sent back
// GET /pgapi/extension/<extensionId>/stats?folder=2024/trip
extension.RESTApi.get.jsonResponse(['/stats'], UserRoles.User, async ({params, query, body, user, session}) => {
  const dir = await extension.gallery.getDirectory(session, String(query.folder ?? ''));
  return {photos: dir.media.length};
});

// a media route: body.media is the media path, checked like UI actions
extension.RESTApi.post.mediaJsonResponse(['/rate'], UserRoles.User, false, async ({media, body, repository}) => {
  media.metadata.rating = 5;
  await repository.save(media);
});
```

- `minRole` is required. `null` makes a `jsonResponse` route public (no login, no user, no session).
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
| `getDirectory(session, path)` | A folder with its media and sub-folders, as the user sees it (`''` for the root). |
| `getPersons(session)` | The persons with a face the user may see, with their face count. |
| `getAlbums(session)` | The albums the user may see. |
| `getMediaRepository(session)` | A repository: `find(where, {skip, take})`, `save(media)`, `delete(media)`. |

The repository only touches media the user may see. `save` writes the `metadata` of existing media (persons follow
`metadata.faces`), `delete` removes media from the DB only (the next indexing adds them back).
Every call takes at most 1000 media and fails as a whole if one of them is hidden or missing.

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
| `ImageRenderer.render` | Rendering a thumbnail or photo. |
| `VideoConverter.convert` | Converting a video. |
| `CoverManager.getCoverForDirectory`, `getCoverForAlbum` | Picking the cover of a folder or album. |
| `ProjectedCacheManager.getCacheForDirectory`, `invalidateDirectoryCache` | Reading and clearing the per-user folder caches. |
| `AlbumManager.deleteAlbum` | Deleting an album (input: its id). `before` still finds the album in the DB, `after` only runs if it was deleted, e.g. to clean up what your extension stored for it. |

All of them are under `extension.events.gallery`. Indexing events only run while indexing: reindex (or reset the DB) to see their effect.

![events_lifecycle](assets/events.png)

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

- Your tables survive reindexing, but not a DB rebuild (see the note in [Who sees what](#who-sees-what)).
  Tables that no extension uses any more are dropped on start (`Extensions.cleanUpUnusedTables`).
- Keep your queries portable: the app runs on SQLite and MySQL/MariaDB.
- `getSQLConnection()` can read every table. DANGEROUS for the app's tables: use `extension.gallery` for media.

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

## Other APIs

- `extension.messengers.addMessenger(name, config, {sendMedia})`: a new messenger, e.g. for the *Top pick* job to send photos with.
  A name that the app or another extension already uses (e.g. `Email`) is logged and skipped; adding one of your own names again replaces it.
- `extension.Logger`: `error`, `warn`, `info`, `debug`, `verbose`, `silly`; the lines are tagged with your extension.
- `extension.paths`: the app's folders (`ImageFolder`, `TempFolder`, `ExtensionFolder`, ...) and path helpers.
- `extension._app`: DANGEROUS. The app's Express app, managers and config, with no access checks. They change between
  versions without notice, and you have to undo your changes in `cleanUp`.

## Development tips

- **Edit loop:** compile, then press the reload button (↻) next to the extension on the admin page (or restart the app).
  Run the app against a throwaway config and DB while developing, so your real gallery isn't touched:
  `node ./src/backend/index --config-path=/tmp/pg/config.json --Database-dbFolder=/tmp/pg`, with your extension
  in the app's `extensions` folder (see [Imports](#imports) for why it must stay inside the app's folder).
- **Logs:** everything the app skipped (an invalid action, a route with a bad path) is in the server log, with the reason.
- **Errors in the browser:** only an `ExtensionError` message reaches the user. Log the details on the server.
- **Examples:** the [sample extension](https://github.com/bpatrik/pigallery2-sample-extension) (TypeScript, every API),
  and the app's e2e test extension `test/playwright/fixtures/extensions/e2e-ui/server.js` (plain JS, a form action, an indicator and a route).
- **Types:** the full API with comments is in
  [IExtension.ts](https://github.com/bpatrik/pigallery2/blob/master/src/backend/model/extension/IExtension.ts)
  and [IClientUIConfig.ts](https://github.com/bpatrik/pigallery2/blob/master/src/common/entities/extension/IClientUIConfig.ts).

## Publishing

1. Put the extension in a public git repository, **with the compiled `server.js`** (and `config.js`): the app doesn't compile it.
2. Add a row to [REPOSITORY.md](https://github.com/bpatrik/pigallery2/blob/master/extension/REPOSITORY.md) with the name,
   the repository link, the README link and a zip download link (e.g. GitHub's `archive/refs/heads/main.zip`).

The app reads the online version of that file, so a new extension shows up on every server without an app release.
When installing, it unpacks the zip into the extensions folder (a single top folder in the zip is removed) and runs `npm install --omit=dev`.
