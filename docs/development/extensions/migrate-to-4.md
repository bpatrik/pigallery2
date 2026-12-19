# Update an extension from 3.x to 4.0

This page is for authors whose extension runs on PiGallery2 3.x. It shows each old call next to its new one.

Only extensions that **add buttons** or **define their own urls** need new code. Events, settings (`config.js`),
own database tables, messengers, `Logger` and `paths` work as before, apart from a [few details](#changes-that-the-log-does-not-show).

An old extension doesn't break the app: 4.0 skips what it can't use and writes the reason to the server log.

| 3.x | 4.0 | |
|---|---|---|
| `ui.addMediaButton(config, callback)` | `ui.addAction({..., action: {handler}})` | [Buttons](#buttons) |
| `jsonResponse(paths, role, (params, body, user) => ...)` | `jsonResponse(paths, role, ({params, query, body, user, session}) => ...)` | [Urls](#urls-jsonresponse) |
| `mediaJsonResponse(['rate'], ...)` with the photo in `body.media` | `mediaJsonResponse(['/rate/*mediaPath'], ...)` with the photo in the url | [Urls about a photo](#urls-about-a-photo-mediajsonresponse) |
| `repository` is the TypeORM repository | `repository` has `find`, `save` and `delete` | [Saving and deleting](#saving-and-deleting-photos) |
| urls start with the `name` of `package.json` | urls start with the folder name | [Where your urls start](#where-your-urls-start) |

## Before you start

1. Update the kit: `npm install pigallery2-extension-kit@4`. Until 4.0.0 is released, use `pigallery2-extension-kit@edge`.
   With TypeScript, the compiler then shows most of the places to change.
2. Say in your `package.json` which app versions you support:

    ```json
    "engines": {
      "pigallery2": ">=4.0.0-0 <5"
    }
    ```

    Only 4.0 and later read this, so it doesn't stop a 3.x app from installing your new version.
    See [Users who stay on 3.x](#users-who-stay-on-3x).

## Buttons

`addMediaButton` is gone. `addAction` gets one object, and the callback is its `handler`:

```ts
// 3.x
extension.ui.addMediaButton({
  name: 'Add keyword',
  svgIcon: {viewBox: '0 0 512 512', items: '<circle cx="256" cy="256" r="200"/>'},
  apiPath: 'add-keyword',
  minUserRole: UserRoles.User,
  skipVideos: true,
  metadataFilter: [{field: 'rating', comparator: '>=', value: 3}],
  reloadContent: true,
  popup: {
    header: 'Add a keyword',
    buttonString: 'Add',
    customFields: [{id: 'keyword', label: 'Keyword', type: 'string', required: true}]
  }
}, async (params, body, user, media, repository) => {
  media.metadata.keywords = [...(media.metadata.keywords ?? []), String(body.data.customFields?.['keyword'])];
  await repository.save(media);
});
```

```ts
// 4.0
extension.ui.addAction({
  id: 'add-keyword',
  label: 'Add keyword',
  svgIcon: {viewBox: '0 0 512 512', items: '<circle cx="256" cy="256" r="200"/>'},
  target: 'media',
  placements: {mediaTile: {}}, // where 3.x showed it: on the photos of the grid
  when: {
    minRole: UserRoles.User,
    media: 'photo',
    metadata: [{field: 'rating', comparator: '>=', value: 3}]
  },
  action: {
    form: {
      header: 'Add a keyword',
      submitLabel: 'Add',
      customFields: [{id: 'keyword', label: 'Keyword', type: 'string', required: true}]
    },
    after: 'reloadContent',
    handler: async ({media, data, user, repository}) => {
      media.metadata.keywords = [...(media.metadata.keywords ?? []), String(data.customFields?.['keyword'])];
      await repository.save(media);
    }
  }
});
```

| `addMediaButton` | `addAction` |
|---|---|
| `name` | `label` is the text. `id` is new: letters, digits, `-` and `_`, unique in your extension. |
| `svgIcon` | The same. |
| (always on the grid) | `target: 'media'` and `placements: {mediaTile: {}}`. A button can now also show in the full-size view and its info panel, see [placements](reference.md#where-a-button-shows-placements). |
| `alwaysVisible: true` | `placements: {mediaTile: {show: 'always'}}` |
| `minUserRole` | `when.minRole`. The default was `LimitedGuest` (also sharing links), now it is `User` for a button that does something. |
| `skipVideos: true` / `skipPhotos: true` | `when.media: 'photo'` / `when.media: 'video'` |
| `metadataFilter` | `when.metadata` |
| `apiPath` | Gone: the app makes the url. A button that only shows something (no `apiPath`) has no `action`. |
| `popup` | `action.form`, with `submitLabel` instead of `buttonString`. `header`, `body`, `fields` and `customFields` keep their names. |
| `reloadContent: true` / `reloadSite: true` | `action.after: 'reloadContent'` / `'reloadSite'` |
| `skipDirectoryInvalidation: true` | `action.invalidateDirectory: false` |
| `callback(params, body, user, media, repository)` | `action.handler({media, data, user, session, repository})`. `data` is the old `body.data`. |

Check these two in your handler:

- **`data.fields` has real types now.** In 3.x, `keywords`, `faces`, `cameraData`, `positionData` and `size` came as JSON text.
  Now they are lists and objects: remove your `JSON.parse()`.
- **You can tell the user what went wrong.** Throw an `ExtensionError` and the popup shows its message,
  see [the handler](reference.md#the-handler).

!!! note "Did you already update for an early 4.0 edge version?"
    `placements` was a list there (`['mediaTile']`), and `alwaysVisible` was a field of the action. In 4.0 such a button is skipped.
    Use `placements: {mediaTile: {show: 'always'}}`.

## Urls: `jsonResponse`

The callback gets one object instead of separate arguments. It also has the `query` of the url now:

```ts
// 3.x
extension.RESTApi.get.jsonResponse(['/hello/:name'], UserRoles.User, (params, body, user) => {
  return {text: `${user?.name} says hello to ${params?.['name']}`};
});
```

```ts
// 4.0
extension.RESTApi.get.jsonResponse(['/hello/:name'], UserRoles.User, ({params, user}) => {
  return {text: `${user.name} says hello to ${params['name']}`};
});
```

Put the `{ }` around the names also if you only used `params`. A callback with one argument looks fine to the app,
so the log says nothing, but `params` would be the whole object.

`rawMiddleware` didn't change.

## Urls about a photo: `mediaJsonResponse`

Two changes: the photo is in the url (`*mediaPath`) instead of `body.media`, and the callback gets one object.

```ts
// 3.x: POST .../rate with {"media": "2024/trip/photo.jpg", "data": {"customFields": {"rating": 5}}}
extension.RESTApi.post.mediaJsonResponse(['rate'], UserRoles.User, true, async (params, body, user, media, repository) => {
  media.metadata.rating = Number(body.data.customFields?.['rating']) as typeof media.metadata.rating;
  await repository.save(media);
});
```

```ts
// 4.0: POST .../rate/2024/trip/photo.jpg with {"rating": 5}
extension.RESTApi.post.mediaJsonResponse(['/rate/*mediaPath'], UserRoles.User, false, async ({media, body, repository}) => {
  media.metadata.rating = Number((body as {rating?: unknown}).rating) as typeof media.metadata.rating;
  await repository.save(media);
});
```

- Change what calls the url too. Encode every folder and file name with `encodeURIComponent`, but not the `/` between them.
- The answer is now what your callback returns. In 3.x it was always `'ok'`; it still is if you return nothing.
- The third argument can be `false` if you only save through `repository`: that refreshes the folder by itself.
- These urls need a method (`get`, `post`, `put` or `delete`, not `use`) and a role (not `null`).
- If a `rawMiddleware` checks something before such a url, give it the same path (`/rate/*mediaPath`). With the old path it never runs.

## Saving and deleting photos

In 3.x, `repository` was the TypeORM repository of all photos. Now it only reaches photos that the user may see, and has three methods:

```ts
// 3.x
await repository.save(media);
await repository.delete(media.id);
const best = await repository.find({where: {metadata: {rating: 5}}, take: 10});
```

```ts
// 4.0
await repository.save(media);   // saves the metadata only
await repository.delete(media); // the photo, not its id
const best = await repository.find({metadata: {rating: 5}}, {take: 10});
```

`repository.delete(media.id)` fails when a user clicks the button, not when the extension loads. So with plain JavaScript,
search your code for it: no compiler warns you.

If you used more of TypeORM there (e.g. `createQueryBuilder`), look at [`extension.gallery`](reference.md#gallery-data-extensiongallery) first.
`extension.db.getSQLConnection()` still gives you everything, but without checking what the user may see.

## Where your urls start

The urls of your extension are `/pgapi/extension/<id>/...`. In 3.x, `<id>` was the `name` of your `package.json`.
Now it is the name of the extension's folder, which can be different on every server.

So don't write these urls into your code. On the server, `extension.RESTApi.url('/hello/Bob')` returns the full url.
In the browser, use [`context.api`](reference.md#client-code-extensionuiaddclientmodule-and-addclientelement).
If another program calls your urls, tell your users: the extension's card in the settings shows where they start.

`extension.extensionId` is the folder name too. The settings of your users stay: they were already saved by folder name.

## Changes that the log does not show

- **Your tables start empty after the update.** 4.0 rebuilds the database on its first start, and that also drops the tables of
  `setExtensionTables`. Keep data that must last in a file, see [Data that must last](reference.md#data-that-must-last).
- **A callback that only takes `params`** gets the whole object, see [above](#urls-jsonresponse).
- **A button without `minRole`** no longer shows for sharing links.
- **Videos have `positionData` too**, and `creationDateOffset` is empty if the file has none (it was `+00:00`).
- **`extension._app` and files deep inside the kit** can change in any version. If you use them, test those parts well.

## Users who stay on 3.x

The app installs the zip of your row in the [extension list](https://github.com/bpatrik/pigallery2/blob/master/extension/REPOSITORY.md),
and a 3.x app doesn't check `engines`. So someone on 3.x who installs your extension gets the new version too.

!!! warning
    On 3.x, an error in `init` stops the whole app: it doesn't start any more until the extension's folder is deleted.
    A call that only 4.0 has is such an error. So always check for 4.0 first, with one of these:

- **Support both.** Good for a few buttons. Set `engines` to `>=3.0.0-0 <5` and check which call exists:

    ```js
    if (typeof extension.ui.addAction === 'function') {
      extension.ui.addAction({ /* 4.0 */ });
    } else {
      extension.ui.addMediaButton({ /* 3.x */ }, callback);
    }
    ```

- **Support only 4.0.** Stop at the top of `init` on an older app:

    ```js
    if (typeof extension.ui.addAction !== 'function') {
      extension.Logger.error('This version needs PiGallery2 4.0 or newer.');
      return;
    }
    ```

    Keep the old code in a `3.x` branch, and link its zip in your README for people who stay on 3.x.

## Check it

1. Run a test copy of PiGallery2 4.0 with your extension, see [Development tips](reference.md#development-tips).
2. Look for `Skipping` and `removed in 4.0` in the server log. These are the messages of old code:

    | Log message | What to do |
    |---|---|
    | `addMediaButton was removed in 4.0, use addAction. Skipping ...` | [Buttons](#buttons) |
    | `Skipping ...: the callback takes 5 parameters. REST callbacks get one object ...` | [Urls](#urls-jsonresponse) |
    | `Skipping ...: rate needs one *mediaPath wildcard ...` | [Urls about a photo](#urls-about-a-photo-mediajsonresponse) |
    | `Skipping action ...: alwaysVisible was replaced by ...` | [Buttons](#buttons), the note about early edge versions |

3. Click every button once, also as a normal user.

Want an AI agent to do the update? Give it this page and the [extension skill](ai-agents.md), then check its work.

Stuck, or something is missing here? Ask in a [discussion](https://github.com/bpatrik/pigallery2/discussions).
