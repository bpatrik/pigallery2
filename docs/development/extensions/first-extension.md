# Your first extension

In this tutorial you write a small extension that puts a **Mark as favourite** button on your photos.
It takes one JavaScript file and no build tools. You need:

- a running PiGallery2 and an admin login,
- access to the server's files (e.g. over SSH or a file share),
- a text editor. Basic JavaScript helps, but you can follow along without it.

!!! tip "Try it on a copy"
    While you experiment, you can run a second PiGallery2 container with its own config folder, so a mistake can't
    touch your real gallery. The [Docker guide](../../setup/docker.md) shows how to start one.

## Step 1: find the extensions folder

| You run PiGallery2 with | The extensions folder is |
|---|---|
| Docker | the `extensions` folder next to your `config.json`: inside the container it is `/app/data/config/extensions` |
| Direct install | the `extensions` folder of the app |

Create it if it isn't there yet.

## Step 2: write the extension

Create a folder `favourite` in the extensions folder, and a file `server.js` in it:

```
extensions/
  favourite/
    server.js
```

```js title="extensions/favourite/server.js"
// The app calls init once, when it loads the extension.
module.exports.init = async (extension) => {

  // Put a button on every photo that is not a favourite yet.
  extension.ui.addAction({
    id: 'mark-favourite',                        // a name for the button, unique in this extension
    label: 'Mark as favourite',                  // shown when you hover the button
    svgIcon: {items: '<polygon points="256,32 318,190 488,190 350,292 402,456 256,358 110,456 162,292 24,190 194,190"/>'},
    target: 'media',                             // it works on photos and videos ...
    placements: {mediaTile: {}, lightbox: {}},   // ... and sits on their tiles and at the top of the full-size view
    when: {
      media: 'photo',                            // only on photos
      metadata: [{field: 'keywords', comparator: '!contains', value: 'favourite'}]  // that aren't favourites yet
    },
    action: {
      after: 'reloadContent',                    // refresh the page afterwards, so the button disappears
      // This runs on the server when someone clicks the button.
      handler: async ({media, user, repository}) => {
        media.metadata.keywords = [...(media.metadata.keywords ?? []), 'favourite'];
        await repository.save(media);
        extension.Logger.info(`${user.name} likes ${media.name}`);
      }
    }
  });
};
```

What it does, line by line:

- `extension` is your connection to the app. Everything your extension adds goes through it.
- `addAction` adds a button. The app draws it, checks who may click it, and calls your `handler` on the server.
- `when` decides where the button shows up: here only on photos without the `favourite` keyword.
- In the `handler`, `media` is the photo that was clicked and `repository` saves it. The app already checked
  that the user may see this photo.

## Step 3: load it

1. Open the admin page (the gear icon) and find **Extensions**. Your extension is listed as `favourite`.
2. Press the reload button (↻) next to it, or restart the app (e.g. `docker restart pigallery2`).
3. Open a folder in the gallery and move the mouse over a photo: a star button appears.
   Click it, and the photo gets the `favourite` keyword. Search for `favourite` to see all of them.
   Open a photo: the star is also at the top of the full-size view (in its ☰ menu on a phone).

!!! note "Nothing shows up?"
    Look at the app's log (`docker logs pigallery2`). The app writes there why it skipped something,
    e.g. `Skipping action mark-favourite: placements must be an object with at least one of mediaTile, lightbox, infoPanel, e.g. {mediaTile: {}}`, and every error of your code.

## Step 4: show which photos are favourites

A button without an `action` is a badge: it only shows, it does nothing when clicked. Add this below the first `addAction`,
inside `init`:

```js
  extension.ui.addAction({
    id: 'is-favourite',
    label: 'Favourite',
    svgIcon: {items: '<polygon points="256,32 318,190 488,190 350,292 402,456 256,358 110,456 162,292 24,190 194,190"/>'},
    target: 'media',
    placements: {mediaTile: {show: 'always'}},   // show it all the time, not only on hover
    when: {metadata: [{field: 'keywords', comparator: 'contains', value: 'favourite'}]}
  });
```

Reload the extension (↻) and the browser page. Every favourite now has a star.

## Step 5: ask the user something

A `form` opens a popup before the handler runs. Change the first button so you can pick the keyword:

```js
    action: {
      after: 'reloadContent',
      form: {
        body: 'Which keyword should the photo get?',
        customFields: [{id: 'keyword', label: 'Keyword', type: 'string', defaultValue: 'favourite', required: true}]
      },
      handler: async ({media, data, repository}) => {
        const keyword = String(data.customFields.keyword).trim();
        if (keyword === '') {
          // shows the message in the popup, which stays open
          throw Object.assign(new Error('The keyword is empty'), {status: 400, isExtensionError: true});
        }
        media.metadata.keywords = [...(media.metadata.keywords ?? []), keyword];
        await repository.save(media);
      }
    }
```

`data.customFields` holds what the user typed, by the `id` of the field. It comes from the browser, so check it before you save it.
An error with a `status` and `isExtensionError: true` shows its message in the popup; any other error is logged, and the user sees a generic error.
(With TypeScript and the extension kit, you write `throw new ExtensionError(400, 'The keyword is empty')` instead.)

## Good to know

!!! warning "The keyword is not written into the photo"
    PiGallery2 never changes your photos. The keyword is only in the app's database, and that database is a copy
    of what is in the photo files: when the app rescans the folder (e.g. because you added a photo to it), the keyword is gone.
    To keep data, save it to a file. See [What lasts](index.md#what-lasts).

- **Who can click:** by default, users with the `User` role and above see the button; sharing links don't.
  Change it with `when: {minRole: ...}`. See [the reference](reference.md#when-a-button-shows-when).
- **Edit, reload, repeat:** after every change in your extension's folder, press ↻ on the admin page. It reads all of the folder again
  (your code, its settings and the packages it needs), so the app doesn't need a restart. Reload the browser page too.

## Where to go next

- [How an extension fits in](index.md#how-an-extension-fits-in): the pictures behind what you just did.
- [Reference](reference.md): settings for your extension, your own urls (REST API), your own database tables,
  hooks into scanning and thumbnails, your own popup in the browser, TypeScript, and publishing to the extension list.
- [Build with an AI agent](ai-agents.md): describe what you want, and let an agent write and explain the code.
