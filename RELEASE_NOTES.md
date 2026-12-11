<!--
Release notes of the next release, written while working on it (see AGENTS.md "Release notes").
Admins read this file in the app ("What's new" popup, about page; from the first heading on, without empty sections);
the release checklist turns it into the GitHub release (it adds New contributors and the Full Changelog link).
Write for users, keep it short, link issues and PRs in full: [#1234](https://github.com/bpatrik/pigallery2/issues/1234).
End every new or reworded line with the version in package.json, e.g. ` [3.9.4-edge]`: edge opens the popup when there are lines
newer than the version the admin confirmed. The app hides these tags; the release checklist removes them.
-->

## Breaking changes
- MySQL needs version 8.0 or newer and MariaDB 10.6 or newer: the persons page now counts the faces with window functions (one query instead of one per person). MySQL 5.7 is no longer supported (it reached its end of life in 2023). SQLite is not affected [3.8.1-edge]
- The failed login log lines quote the user name and the sharing key (`for user:"admin"`), so a user name can't fake a log line. Fail2Ban filters that match up to the IP keep working [#519](https://github.com/bpatrik/pigallery2/issues/519) [3.8.1-edge]
- Extensions: media routes take the media from the url (`/rate/*mediaPath`) instead of `body.media`, so they also work on GET and a link or an image can point at them; they send back what the extension returns. An extension that still sends `body.media` is logged and that route is skipped until it is updated [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.6-edge]
- Extensions: the urls of an extension start with its folder name (`/pgapi/extension/<folder>/`) instead of the name in its `package.json`. Extensions that build their urls with `context.api` (browser) or `extension.RESTApi.url()` (server) keep working; a url written into the code or into another tool changes if the folder is named differently. The extension's card in the settings shows where its urls start. [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.6-edge]
- Extensions: `placements` of `addAction` is an object with the options of each place instead of a list, and `alwaysVisible` moved into it: `placements: ['mediaTile']` becomes `{mediaTile: {}}`, `alwaysVisible: true` becomes `{mediaTile: {show: 'always'}}`; in the lightbox `smallScreen` and `bigScreen` choose between its top bar and its ☰ menu. The app skips (and logs) an action in the old form [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.7-edge]

## Main new features
- Extensions can bring their own popup for their buttons: a small class in plain JavaScript or TypeScript (no Angular needed) with its own HTML and CSS gets the photo and sends its data to the extension. It can call the extension's own routes (e.g. for suggestions), show messages, open pages of the app and follow the app's language. Extensions can also run their own code when the app starts; admins get a notification when it fails. Its CSS, images and libraries can come along too. Only the files and folders an extension declares are served, and only to logged-in users [#1273](https://github.com/bpatrik/pigallery2/issues/1273) [3.9.4-edge]
- Extensions can stream files for a photo or video, e.g. a converted video, video segments or a generated image, at a url that a link, an image or a video player can use. Users only reach the files of the media they may see [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.6-edge]
- Extensions can put their buttons into the full-size view of a photo (the lightbox: in its top bar, or in its menu on a phone) and into its info panel, not only on the photos of the grid, e.g. to rate, tag or mark the photo you are looking at. After a button that changes the photo, the lightbox stays on it, or moves on to the next one if the photo is gone. So extensions can now add long-requested buttons, e.g. copy a link [#257](https://github.com/bpatrik/pigallery2/issues/257), share a photo [#243](https://github.com/bpatrik/pigallery2/issues/243), rate it [#805](https://github.com/bpatrik/pigallery2/issues/805), use it as the folder thumbnail [#679](https://github.com/bpatrik/pigallery2/issues/679), open its folder [#1167](https://github.com/bpatrik/pigallery2/issues/1167) or delete it [#76](https://github.com/bpatrik/pigallery2/issues/76) [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.7-edge]
- Extensions can show their own content on the gallery page: above the folders, below them or right above the photos, on the start page, in folders or in search results, e.g. an "about" text or a keyword cloud [#940](https://github.com/bpatrik/pigallery2/issues/940) [#747](https://github.com/bpatrik/pigallery2/issues/747) [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.8-edge]
- An extension's button in the info panel can sit right next to the details it is about, e.g. a "Mark" button right below the keywords, not only at the top [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.8-edge]
- Extensions can show their own content in the info panel of a photo too, next to the details it is about, e.g. the lens of the photo after its camera data [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.8-edge]
- Extensions can also show a line of their own under the caption of the full-size view, e.g. how long ago a photo was taken [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.8-edge]
- Keys typed into a text field in the full-size view (e.g. one of an extension) no longer page or close it [3.9.8-edge]
- JPEG XL (`.jxl`) photos are supported, if the libvips of your install can read them (PiGallery2 checks this at startup) [#1135](https://github.com/bpatrik/pigallery2/issues/1135) [3.8.1-edge]

## Under the hood

## Further changes
- The info panel shows the new details of the open photo after the gallery reloaded (e.g. after an upload), and a photo that disappears while it is open moves on to the next one instead of the first one [3.9.7-edge]
- The buttons of the lightbox's top bar work with the keyboard (Tab) and screen readers, and its full screen shows the whole page, so popups and messages show there too [3.9.7-edge]
- When you scroll fast or drag the scroll handle, a timeline fades in next to the scrollbar: the years and months of the photos (or the letters, ratings, folders, ... of the order), with dots that grow with the number of photos. On a phone the scroll handle is a thumb-sized tab at the edge of the screen, next to the date [3.9.6-edge]
- Installing an extension again (e.g. an update) replaces the running one instead of failing or running two copies [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.6-edge]
- Extensions can run background work on the whole gallery (e.g. tag every new photo), not only for the user of a request [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.6-edge]
- Extensions can react when an album is deleted (`extension.events.gallery.AlbumManager.deleteAlbum`), e.g. to clean up what they stored for it [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.2-edge]
- Extensions can declare the app versions they support (`"engines": {"pigallery2": ">=4.0.0-0 <5"}` in their `package.json`). The app doesn't load an extension on another version and says why in the log and in the extension's settings, where "Load on any app version" loads it anyway. An extension without a range loads as before. Switching an extension on or off in its settings now applies on save, without a restart [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.1-edge]
- An extension that fails to start is logged and skipped, and the other extensions still load. Reloading, switching off or deleting an extension now removes everything it registered, also if its own clean up fails (its routes, buttons and messengers stayed before); its tables are no longer registered twice after a reload. An extension can no longer replace a messenger of the app or of another extension. Extensions can read the app version as `extension.apiVersion` [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.1-edge]
- The creation date in the form of an extension action is a date and time picker, in the time zone of the photo; correcting the time zone in the same form keeps the time the photo shows [3.9.2-edge]
- With "Loop Slideshow" on (the default), going back from the first photo of the lightbox now jumps to the last one too, with a loop icon like the one on the last photo [3.8.1-edge]
- On desktop, the search field grows (animated) into the free space of the top bar while you type in it [3.9.1-edge]
- The search suggestions also work in the middle of the search text: for the word before the cursor, also right after a `(` [3.9.1-edge]
- The search builder is easier to read: every group (and, or, some of) is a box with its own Add button, the rows line up, the delete buttons are quiet grey icons, ranges show both ends ("3 – 5"), and narrow screens put the value under the type instead of cutting off the row [3.9.2-edge]
- The text rows of the query builder (search dialog, albums, random link, user queries) suggest the values of their type while you type, e.g. only keywords in a Keyword row [3.9.1-edge]
- An empty folder that allows uploads now says so and offers an Upload button (a folder that only holds its `.uploader.pg2conf` showed nothing before) [3.8.1-edge]
- New [Fail2Ban guide](https://bpatrik.github.io/pigallery2/setup/advanced/fail2ban/) (also in the Portainer & NPM guide) to ban IPs that keep failing to log in [#519](https://github.com/bpatrik/pigallery2/issues/519) [3.8.1-edge]
- New `Server.Log.file` setting: PiGallery2 can also write its log to a file (ISO dates, no colours, rotated at 10 MB), e.g. for Fail2Ban on hosts without journald like Unraid [#519](https://github.com/bpatrik/pigallery2/issues/519) [3.8.1-edge]
- PiGallery2 warns (in the log and on the admin page) when a login comes through a reverse proxy that `Server.trustProxy` doesn't trust, as failed logins then show the proxy's IP [3.8.1-edge]
- New default theme: `modern` (Settings → Gallery → Themes; `classic` is the old look): deeper colors, no tile borders, gradients behind the texts over photos and softer motion. The built-in themes (`classic`, `modern`) are always up to date and read-only in the settings; add a new theme to customize one. The look of the gallery is now set by CSS variables (e.g. `--item-radius`, `--overlay-background`), so custom themes can change it with a few lines. [3.8.1-edge]

## Bug fixes
- Going back to the gallery from another page (e.g. the albums) shows the same photos again: content above them that shows up later (e.g. of an extension) no longer moves the page down [3.9.8-edge]
- Behind a reverse proxy (e.g. nginx), requests no longer fail now and then with a 502 when the proxy reuses a connection that the server just closed [3.9.8-edge]
- Reindexing clears what was removed from a photo or video (or its sidecar file): its caption, title, keywords, rating, faces, camera and GPS data, place and time zone stayed in the gallery and in searches before [3.9.2-edge]
- Reindexing a folder no longer writes every photo and video of it to the DB again, only the changed ones (less disk writing on a Raspberry Pi and SD cards) [3.9.2-edge]
- MySQL/MariaDB keep the GPS coordinates and the camera data (f-stop, exposure, focal length) exactly; they were rounded to 6 digits, which moved a photo on the map by up to about 10 m. The DB is rebuilt on the first start after the update (users are kept) [3.9.2-edge]
- The search suggestions show up while typing on keyboards that send no key events (e.g. Samsung's), not only now and then [3.9.1-edge]
- Taking a suggestion with the right arrow puts the cursor after it and scrolls a long search text there [3.9.1-edge]
- The insert arrow of a search suggestion only fills it in, without searching; Escape closes the suggestions; a suggestion picked with the arrow keys stays picked when more suggestions arrive from the server [3.9.1-edge]
- The search suggestions follow the dark mode, and the grey inline hint no longer shows mixed-up text while you pick a suggestion [3.9.1-edge]
- Enter in an empty search bar no longer lists every photo, and the search bar clears when you go back to a folder [3.9.1-edge]
- A search that starts with a group in brackets and ends with another one (e.g. `(keyword:a or keyword:b) and 2-of:(caption:c position:d)`) is understood as written; the brackets got mixed up before, which changed the grouping and cut off the last letter [3.9.1-edge]
- The face counts of the persons are updated after an extension button deletes or edits a photo (a person who lost their last face there stayed listed with the old count) [3.8.1-edge]
- The frame rate of videos is saved in the DB, so the info panel of the lightbox shows it ("fps"). The DB is rebuilt on the first start after the update (users are kept) [3.9.2-edge]
- The Top Pick job shows the settings of the messengers that extensions add (e.g. the text of the sample extension's messenger); it only knew the messengers that existed when the app started [#1318](https://github.com/bpatrik/pigallery2/issues/1318) [3.9.2-edge]
- A search or album that is too large for the database (mostly a "some of" query with many items and a high minimum) now says so and how to make it smaller, instead of "Unknown server error" [3.8.1-edge]
- The login page and the password page of a sharing use the standard autofill field names (`username`, `current-password`), so password managers fill both the user name and the password instead of the user name only [#1429](https://github.com/bpatrik/pigallery2/issues/1429) [3.8.1-edge]
- The info bar of a grid photo no longer leaves a line of the photo visible below it at some zoom levels [3.8.1-edge]
- Opening a photo that is cut by the bottom or top of the screen no longer makes the page jump: the lightbox opens from where the photo is [3.8.1-edge]
- Indexing no longer crashes and restarts the app on an empty or 1-byte photo file (Node 26, e.g. the Docker images) [#1408](https://github.com/bpatrik/pigallery2/issues/1408) [3.8.1-edge]
- Indexing logs a warning for a photo or video it can't read (e.g. a recording cut off by a dead battery, "moov atom not found"), instead of indexing it silently. The file still shows in the gallery [#1426](https://github.com/bpatrik/pigallery2/issues/1426) [3.8.1-edge]
- Indexing no longer fails a whole folder when a file is deleted during the scan or is a broken symlink: only that file is skipped [3.8.1-edge]
- The map in the info panel of a photo shows a pin again, not a big blue dot, also when the small map of the folder was not on the screen [3.8.1-edge]
- The map in the info panel follows the photo when you step to the next or previous photo, so its pin stays in the middle [3.8.1-edge]
- Users, sharings and albums that filter by a relative date (e.g. this day in earlier years) now show the current day's folders, counts, covers and faces, not the ones from the day they were first opened [#1405](https://github.com/bpatrik/pigallery2/issues/1405) [3.8.1-edge]
- When the OIDC provider denies the access or the OIDC login fails, the login page says so instead of showing a raw error [#1422](https://github.com/bpatrik/pigallery2/issues/1422) [3.8.1-edge]
- Error messages no longer tell normal users where the photos are on the server or what the database error was (only the server log and developers see that) [3.8.1-edge]
- A new install with an empty photo folder shows an empty gallery instead of "Error during listing the directory" (the folder still has to stay non-empty once photos are indexed, so an unmounted drive can't wipe the gallery) [3.8.1-edge]
<!-- TODO after this release: bump the Umbrel package (bpatrik/umbrel-apps branch add-pigallery2, getumbrel/umbrel-apps#6409) to this version
     and remove its note that the gallery shows an error until the Photos folder is connected (umbrel-app.yml: description and folderAccess note). -->

