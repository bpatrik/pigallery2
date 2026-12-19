# Extensions

An extension adds a feature to PiGallery2 without changing the app itself. It is a small folder of code that you drop
next to the app: the app loads it, and you can switch it on and off on the admin page.

Some things extensions do today:

- put a button on every photo, e.g. *mark as favourite*, *send to my photo frame*, *add a keyword*,
- show a small badge on photos, e.g. a star for 5-star photos, or their own content on the photos of the grid, e.g. the rating or a video preview while the mouse is over it,
- show their own content on the gallery page, in the info panel of a photo or under its caption, e.g. an *about* text or *taken 11 years ago*,
- add a page of their own to the app, with a tab in the navbar, e.g. a timeline or statistics,
- show a photo or video themselves, e.g. play a video that your browser can't (by converting it on the fly), always or only when the browser fails,
- read extra metadata while the app scans your photos (e.g. from another photo manager's database),
- skip folders while scanning, pick folder covers, render thumbnails differently,
- send photos somewhere (a new *messenger* for the *Top pick* job).

You don't need to know Angular, Express or how PiGallery2 works inside. A little JavaScript is enough for a first extension.

## Where to start

<div class="grid cards" markdown>

- **I want to use extensions**

    Read [Installing extensions](#installing-extensions) below.

- **I want to write my first one**

    Follow [Your first extension](first-extension.md): one file, no build step, about 15 minutes.

- **I want to let an AI agent write it**

    Give your agent the skill that ships with the extension kit: [Build with an AI agent](ai-agents.md).

- **I need the details**

    Every API, option and rule is in the [Reference](reference.md). The code comments of the
    [extension kit](https://www.npmjs.com/package/pigallery2-extension-kit) say the same, right in your editor.

- **My extension was written for 3.x**

    [Update an extension from 3.x to 4.0](migrate-to-4.md) shows each old call next to its new one.

</div>

## Installing extensions

```mermaid
flowchart LR
  R[Extension list<br>on GitHub] -->|Install on the admin page| F
  Y[Your own folder] -->|copy it there| F
  F[extensions folder] --> A[PiGallery2 loads it<br>at start or on reload ↻]
  A --> S[Admin page: switch on/off,<br>settings, reload, delete]
```

- The admin page lists your extensions under **Extensions**. From there you can install one from the
  [extension list](https://github.com/bpatrik/pigallery2/blob/master/extension/REPOSITORY.md), switch it on or off,
  change its settings, reload it (↻) or delete it.
- Extensions live in the extensions folder, one sub-folder each. In Docker it is `/app/data/config/extensions`,
  so it is next to your `config.json` on the host. Without Docker it is the `extensions` folder of the app
  (setting `Extensions.folder`).
- `Extensions.enabled` switches the whole extension system off.

!!! warning "Only install extensions you trust"
    An extension runs inside the app, with the same rights as the app: it can read your photos and the app's database.
    It is like installing any other program on your server.

## How an extension fits in

PiGallery2 has two halves: the **server** (your Raspberry Pi, NAS, ...) that reads the photos, and the **browser** that shows them.
An extension is mostly server code. The app draws its buttons and popups for it, so most extensions have no browser code at all.

```mermaid
flowchart LR
  subgraph Browser["Browser (phone, laptop)"]
    UI[Gallery page<br>with your button]
    CM[Your browser code<br><i>optional</i>]
  end
  subgraph Server["Server (your Raspberry Pi)"]
    APP[PiGallery2]
    EXT[Your extension<br>server.js]
    DB[(Database)]
    PH[/Photo folder<br>read only/]
  end
  UI <-->|clicks, pages| APP
  CM <-->|your own routes| APP
  APP <-->|calls your code| EXT
  APP --- DB
  APP --- PH
```

The app starts your extension by calling its `init` function, once. In `init`, your extension tells the app what it adds:
"put this button on the photos", "answer this url", "call me when you read a photo's metadata". After that, the app
calls your code whenever one of those things happens.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Loaded: app starts,<br>extension installed<br>or switched on
  Loaded --> Running: init() adds buttons,<br>routes, events
  Running --> Stopped: reload ↻, switched off,<br>deleted, app restart
  Stopped --> Loaded: reload ↻
  note right of Stopped
    cleanUp() runs, then the app
    removes everything init() added
  end note
```

**Reload (↻)** reads the extension's folder again: its code, its settings (the values the admin saved are kept) and the npm packages
it needs. A folder you copied into the extensions folder while the app runs works too. Only a few things still need an app restart,
e.g. an npm package with native code that is already loaded. See [the reference](reference.md#lifecycle).

### What happens when someone clicks your button

The app does the boring and the risky parts: it checks who clicked and whether they may see that photo,
before your code runs.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant A as PiGallery2
  participant E as Your extension
  U->>B: clicks your button on a photo
  B->>U: shows your form (if you have one)
  U->>B: fills it in, presses Execute
  B->>A: run action "add-keyword" on photo.jpg
  A->>A: logged in? role high enough?<br>may this user see photo.jpg?
  A->>E: handler({media, data, user, ...})
  E->>A: done (or an error message)
  A->>B: refresh the folder, close the popup
```

### Who sees what

PiGallery2 hides some photos from some users (allow and block lists in the settings, sharing links that show one folder).
The app hands your code a **session** with every click and request: what the user may see. Give it back to the app
when you ask for photos (`extension.gallery`), and you only get what that user may see.

```mermaid
flowchart LR
  P[All photos] --> L{Allow / block lists<br>of the user}
  L --> S{Sharing link?<br>only the shared folder}
  S --> V[What this user<br>may see]
  V --> X[extension.gallery<br>with the user's session]
```

A few APIs skip these checks. The code comments and the reference mark them **DANGEROUS**.

### Changing what the app does: events

Besides buttons and routes, an extension can step into the app's own work, e.g. while it scans a folder.
Each step has a `before` and an `after` hook: `before` can change what goes in (or skip the app's step),
`after` can change what comes out.

```mermaid
flowchart LR
  I[input] --> B[your before hook] --> S[the app's step,<br>e.g. read metadata] --> A[your after hook] --> O[output]
  B -. "stopPropagation:<br>your before hook returns the output" .-> O
```

Where the hooks are, when a folder is opened for the first time:

```mermaid
flowchart TD
  O([User opens a folder]) --> Q{Already indexed?}
  Q -->|no| SC[DiskManager.scanDirectory<br>DiskManager.excludeDir]
  SC --> MD[MetadataLoader.loadPhotoMetadata<br>MetadataLoader.loadVideoMetadata]
  MD --> SV[(Saved to the database)]
  SV --> IV[ProjectedCacheManager.invalidateDirectoryCache]
  IV --> DI[IndexingManager.directoryIndexed]
  DI --> CA
  Q -->|yes| CA[ProjectedCacheManager.getCacheForDirectory<br>if this user has no cached counts yet]
  CA --> CV[CoverManager.getCoverForDirectory]
  CV --> R([Folder shown])
  R --> T{Thumbnail exists?}
  T -->|no| IR[ImageRenderer.render]
  T -->|yes| D([Thumbnails shown])
  IR --> D
```

Videos go through `VideoConverter.convert` when they are converted; deleting an album runs `AlbumManager.deleteAlbum`.
Every search runs `SearchManager.search`: your extension can add photos to its result.

### What lasts

The app's database is a **cache** of your photo folder, not the place to keep data forever.

| Where you save it | Survives a rescan of the folder | Survives an app upgrade that rebuilds the database |
|---|:-:|:-:|
| Changes to a photo's metadata in the database | ✗ | ✗ |
| Your extension's own database tables | ✓ | ✗ |
| A file (e.g. in your extension folder, or an `.xmp` sidecar next to the photo) | ✓ | ✓ |

## More examples

- [Sample extension](https://github.com/bpatrik/pigallery2-sample-extension): uses almost every API, in TypeScript.
- [Extension list](https://github.com/bpatrik/pigallery2/blob/master/extension/REPOSITORY.md): extensions written by others.
- Background of the feature: [#743](https://github.com/bpatrik/pigallery2/issues/743) and [#1318](https://github.com/bpatrik/pigallery2/issues/1318).
