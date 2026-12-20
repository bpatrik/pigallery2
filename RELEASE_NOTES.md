<!--
Release notes of the next release, written while working on it (see AGENTS.md "Release notes").
Admins read this file in the app ("What's new" popup, about page; from the first heading on, without empty sections);
the release checklist turns it into the GitHub release (it adds New contributors and the Full Changelog link).
Write for users, keep it short, link issues and PRs in full: [#1234](https://github.com/bpatrik/pigallery2/issues/1234).
End every new or reworded line with the version in package.json, e.g. ` [3.9.4-edge]`: edge opens the popup when there are lines
newer than the version the admin confirmed. The app hides these tags; the release checklist removes them.
-->

## Highlights
- **Extensions can do much more.** They can add their own pages, buttons, popups and content almost anywhere in the app: the gallery page, the photos of the grid, the full-size view and its info panel. They can also add search terms and jobs, and show files that your browser can't. [How to write one](https://bpatrik.github.io/pigallery2/development/extensions/) [#1318](https://github.com/bpatrik/pigallery2/issues/1318)
- **Smart search.** Type `dog on the beach` and find the photos that look like it, without any tags. It is an official extension: install [Smart search](https://github.com/bpatrik/pigallery2-smart-search-extension) in the settings under *Extensions*. The AI model runs on your own server, and no photo leaves it. It needs the Debian Docker image.
- **A fresh look.** There is a new `modern` theme, a nicer map with photo previews and a dark mode, a timeline next to the scrollbar, and a search bar, search builder and filters that are easier to use, also on a phone. Existing installs keep their theme: switch under *Settings → Gallery → Themes*.
- **Much faster with big galleries.** Listing very many photos at once is about 5x faster, and opening a folder with many subfolders for the first time about 4-8x. [Measurements](https://github.com/bpatrik/pigallery2/issues/1472)

## Before you update
- The DB is rebuilt on the first start, so the first indexing takes a while. Users are kept.
- MySQL has to be 8.0 or newer, MariaDB 10.6 or newer. SQLite is not affected.
- Extensions written for 3.x need an update. The app skips what it can't use, and the log says why. Extension authors: [how to update](https://bpatrik.github.io/pigallery2/development/extensions/migrate-to-4/).
- OIDC: existing users are linked to their account by stricter rules. If your provider sends no user name (e.g. Google), set "Allowed email domains" before the update.
- If you block photos from some users with a search, check what they see now: blocking a text or a place no longer also hides all photos without a caption or location.

<details>
<summary>All changes in detail</summary>

### Breaking changes
- MySQL needs version 8.0 or newer and MariaDB 10.6 or newer: the persons page now counts the faces with window functions (one query instead of one per person). MySQL 5.7 is no longer supported (it reached its end of life in 2023). SQLite is not affected
- The failed login log lines quote the user name and the sharing key (`for user:"admin"`), so a user name can't fake a log line. Fail2Ban filters that match up to the IP keep working [#519](https://github.com/bpatrik/pigallery2/issues/519)
- OIDC strict security: an existing user is only linked to an OIDC account by a verified email that is also their user name, no longer by the user name the provider sends (anyone who could pick that name at the provider could take over a not yet linked user). Users that are already linked keep working; a new user is not created if a user with that name already exists. With allowed domains set, the email has to be verified too. Normal (non-strict) OIDC is not affected [GHSA-j9w3-5xf6-3vxw](https://github.com/bpatrik/pigallery2/security/advisories/GHSA-j9w3-5xf6-3vxw)
- OIDC without strict security: if your provider sends no user name (e.g. Google), users are matched by the part of their email before the `@` only when "Allowed email domains" is set. Without it, the app user name has to be the full, verified email. If you rely on this, set your domains before the update. Providers that send a user name (e.g. Authentik) are not affected
- Extensions: media routes take the media from the url (`/rate/*mediaPath`) instead of `body.media`, so they also work on GET and a link or an image can point at them; they send back what the extension returns. An extension that still sends `body.media` is logged and that route is skipped until it is updated [#1318](https://github.com/bpatrik/pigallery2/issues/1318)
- Extensions: the urls of an extension start with its folder name (`/pgapi/extension/<folder>/`) instead of the name in its `package.json`. Extensions that build their urls with `context.api` (browser) or `extension.RESTApi.url()` (server) keep working; a url written into the code or into another tool changes if the folder is named differently. The extension's card in the settings shows where its urls start. [#1318](https://github.com/bpatrik/pigallery2/issues/1318)
- Extensions: `extension.ui.addMediaButton()` is replaced by `extension.ui.addAction()`, which can also put a button into the full-size view and the info panel. An extension that still calls it keeps running, but its button is missing and the log says why [#1318](https://github.com/bpatrik/pigallery2/issues/1318)
- Extensions: the callbacks of `jsonResponse` and `mediaJsonResponse` get one object (`({params, query, body, user}) => ...`) instead of separate arguments. A route with an old callback is logged and skipped until the extension is updated [#1318](https://github.com/bpatrik/pigallery2/issues/1318)

### Extensions
- **Buttons and popups**: buttons on the photos of the grid, in the full-size view and in its info panel, and in the gallery navbar for the open folder or search, with a popup of the extension's own. So long-requested buttons can now be extensions: copy a link [#257](https://github.com/bpatrik/pigallery2/issues/257), share [#243](https://github.com/bpatrik/pigallery2/issues/243), rate [#805](https://github.com/bpatrik/pigallery2/issues/805), use as the folder thumbnail [#679](https://github.com/bpatrik/pigallery2/issues/679), open the folder [#1167](https://github.com/bpatrik/pigallery2/issues/1167), index this folder again [#1508](https://github.com/bpatrik/pigallery2/issues/1508) or delete [#76](https://github.com/bpatrik/pigallery2/issues/76) [#1273](https://github.com/bpatrik/pigallery2/issues/1273) [4.0.0-rc.1]
- **Pages and content**: own pages with a tab in the navbar, and own content on the gallery page, on the photos of the grid, in the info panel and under the caption of the full-size view, e.g. an "about" text, a keyword cloud or a rating [#940](https://github.com/bpatrik/pigallery2/issues/940) [#747](https://github.com/bpatrik/pigallery2/issues/747) [#1047](https://github.com/bpatrik/pigallery2/issues/1047)
- **Photos and videos**: an extension can show a photo or video itself, e.g. convert a video that your browser can't play, and send files for it. Users only reach the files of the media they may see
- **Search**: own search terms (e.g. `similar:(red car)`) with suggestions, and own photos in the result, sorted by the new "relevance" sorting
- **Background work**: own jobs, a signal when a folder was indexed or an album deleted, access to the thumbnails, and work on the whole gallery instead of only for one user
- **Installing and updating**: an update, the reload button (↻) and switching an extension on or off work without a restart. Reloading or deleting an extension removes everything it added. The first install works in Docker too
- **Safer**: an extension that fails to start no longer stops the others, and one with changed settings no longer breaks the app's settings. An extension can declare the app versions it supports; "Load on any app version" in its settings loads it anyway
- All details: [#1318](https://github.com/bpatrik/pigallery2/issues/1318) and the [extension docs](https://bpatrik.github.io/pigallery2/development/extensions/)

### Look and feel
- New default theme: `modern` (Settings → Gallery → Themes; `classic` is the old look): deeper colors, no tile borders, gradients behind the texts over photos and softer motion. The built-in themes (`classic`, `modern`) are always up to date and read-only in the settings; add a new theme to customize one. The look of the gallery is now set by CSS variables (e.g. `--item-radius`, `--overlay-background`), so custom themes can change it with a few lines.
- The map looks nicer: a group of nearby photos shows one of its photos with their number (also when the map opens from a link, where photos hid each other), the map is dark in dark mode also with OpenStreetMap, and the preview of a photo fits on a phone. Flights are drawn as even arcs that go the short way around the Earth (e.g. over the Pacific), and a dot marks where a track ends
- The mouse wheel zooms the big map smoothly instead of step by step
- When you scroll fast or drag the scroll handle, a timeline fades in next to the scrollbar: the years and months of the photos (or the letters, ratings, folders, ... of the order), with dots that grow with the number of photos. On a phone the scroll handle is a thumb-sized tab at the edge of the screen, next to the date
- The filters of the gallery can also filter by the number of faces, and they work better on a phone: swipe between them, and "Select only this" works without a mouse. You also see how many items match. The dates below the bars (number of photos over time) don't run into each other any more
- The search builder is easier to read: every group (and, or, some of) is a box with its own Add button, the rows line up, the delete buttons are quiet grey icons, ranges show both ends ("3 – 5"), and narrow screens put the value under the type instead of cutting off the row
- The text rows of the query builder (search dialog, albums, random link, user queries) suggest the values of their type while you type, e.g. only keywords in a Keyword row
- On desktop, the search field grows (animated) into the free space of the top bar while you type in it
- The search suggestions also work in the middle of the search text: for the word before the cursor, also right after a `(`
- With "Loop Slideshow" on (the default), going back from the first photo of the lightbox now jumps to the last one too, with a loop icon like the one on the last photo
- The buttons of the lightbox's top bar work with the keyboard (Tab) and screen readers, and its full screen shows the whole page, so popups and messages show there too
- Thumbnails are sharp on phones and other high resolution screens: the app picks their size for the real pixels of the screen. Such screens now load bigger thumbnails. Only the smallest size is generated in advance by default, so the first view of a folder can take longer there: add more sizes (e.g. 540 and 1080) to the *Photo Converting* job if your server is slow. The full-size view loads a smaller preview on wide screens, if that is enough for the screen, by @patxixi in [#1216](https://github.com/bpatrik/pigallery2/pull/1216) ([#1169](https://github.com/bpatrik/pigallery2/issues/1169))
- An empty folder that allows uploads now says so and offers an Upload button (a folder that only holds its `.uploader.pg2conf` showed nothing before)

### Performance
- **Big galleries are about 4-8x faster.** Listing very many photos at once (e.g. the whole gallery) is about 5x faster, and opening a folder with many subfolders for the first time about 4-8x; on a home server with 80k photos it was even more. Measurements and details: [#1472](https://github.com/bpatrik/pigallery2/issues/1472)
- Zooming the map is much faster with many GPX tracks: the pins of nearby tracks are grouped, and a track is only drawn when it is on the screen and big enough to see. The map also opens faster with many photos
- The Photo Converting job converts several photos at once, up to the number of CPUs - 1 or the "Concurrent photo generation limit" setting, so it finishes faster, by @jdavidpeter in [#1427](https://github.com/bpatrik/pigallery2/pull/1427) ([#1425](https://github.com/bpatrik/pigallery2/issues/1425))
- The Album Cover Filling job also prepares the covers of folders that nobody opened yet. It skipped them, so their first opening was slow
- Reindexing a folder no longer writes every photo and video of it to the DB again, only the changed ones (less disk writing on a Raspberry Pi and SD cards)
- A search lists up to 25,000 photos and videos by default instead of 10,000 (`Search.maxMediaResult`). Existing installs keep their saved value: raise "Maximum media result" in the search settings (advanced) if you like [#1472](https://github.com/bpatrik/pigallery2/issues/1472)
- `Server.Log.logServerTiming` also shows the total time, the number of listed photos and videos, the time and size of the JSON, and the time a folder waits for its covers and for indexing

### Other new features
- Search for only the photos or only the videos with `type:photo` and `type:video`, e.g. `person:John and type:video`. It is also in the query builder ("Type"), and works in saved searches and in the allow and block queries of users, by @cat101 in [#1438](https://github.com/bpatrik/pigallery2/pull/1438)
- The title of a photo (e.g. set in digiKam or Lightroom) is searchable: a plain search finds it, and `title:` searches titles only, by @cat101 in [#1162](https://github.com/bpatrik/pigallery2/pull/1162)
- JPEG XL (`.jxl`) photos are supported, if the libvips of your install can read them (PiGallery2 checks this at startup) [#1135](https://github.com/bpatrik/pigallery2/issues/1135)
- Videos with a GPS position show on the map and in the info panel, and the `km-from` search finds them. The position comes from the video itself (phones write it as a location tag, other tools as XMP) or from its sidecar file, by @cycsmail in [#1346](https://github.com/bpatrik/pigallery2/pull/1346) ([#1260](https://github.com/bpatrik/pigallery2/issues/1260))
- The app is available in Czech, by @100karel in [#1477](https://github.com/bpatrik/pigallery2/pull/1477)
- New `Server.Log.file` setting: PiGallery2 can also write its log to a file (ISO dates, no colours, rotated at 10 MB), e.g. for Fail2Ban on hosts without journald like Unraid [#519](https://github.com/bpatrik/pigallery2/issues/519)
- New [Fail2Ban guide](https://bpatrik.github.io/pigallery2/setup/advanced/fail2ban/) (also in the Portainer & NPM guide) to ban IPs that keep failing to log in [#519](https://github.com/bpatrik/pigallery2/issues/519)
- PiGallery2 warns (in the log and on the admin page) when a login comes through a reverse proxy that `Server.trustProxy` doesn't trust, as failed logins then show the proxy's IP
- The *Indexing* job can index a single folder and its subfolders: set its new *Folder* option (relative to the images folder), in a schedule or when starting it through the API. Handy after editing photos in place in another tool, which PiGallery2 doesn't notice on its own [#1508](https://github.com/bpatrik/pigallery2/issues/1508) [4.0.0-rc.1]
- E-mails can be sent through an SMTP server that needs no login: the SMTP user and password can be left empty in the settings [#1433](https://github.com/bpatrik/pigallery2/pull/1433)

### Security fixes
- A "some of" search that needs more matches than it has items (e.g. `5-of:(cat dog)`) finds nothing, instead of everything. A user's allow query or a sharing link with such a search showed the whole gallery, and now shows nothing. Albums with it can show their old count and cover until the photos change
- Photos and other files of the gallery can no longer run scripts when you open their direct link
- The name, author and description of a GPX track are shown as text on the map, so a GPX file can no longer run scripts [4.0.0-rc.1]
- Sharing a top-level folder (e.g. `trip`) no longer also gives access to the photos of other folders with the same name (e.g. `other/trip`) through the search or a direct link. Existing sharing links are fixed too. The directory allow and block lists had the same problem: they now only apply to the folder you set
- Adding a user always creates a new one and never changes an existing user
- The "Face starring right" only allows starring a face. The server also accepted a new name for the person
- The `.saved_searches.pg2conf` file of a folder is only used by the server and can no longer be downloaded
- Unlinking a user from their OIDC account logs them out right away. Before, they stayed logged in until another user or sharing link was changed
- The directory allow and block lists, sharing and the search handle folders with a `*` or `?` in their name correctly. Slashes at the start or end of a list entry (e.g. `trip/`) no longer make a difference
- A failed login takes the same time whether the user exists or not, so it no longer tells which user names exist
- The search field drops empty brackets (e.g. `cat or ()`), and the server no longer saves a query with them (allow and block lists, albums, sharing links, settings): they matched everything. With an allow or block list or a sharing link that was already saved with them, the gallery is empty until you fix it, and the log tells why

### Bug fixes
- The duration of a GPX track on the map is right (it showed seconds instead of minutes) [4.0.0-rc.1]
- The "Use chroma subsampling" setting (`Media.Photo.smartSubsample`) is gone, it is always on now (the default): turning it off saved little, and made the Temp Folder Cleaning job delete all thumbnails. If you had it off, the thumbnails are generated again [4.0.0-rc.1]
- A thumbnail that is requested again while it is still being generated (e.g. by two extensions) is no longer sent half-written, and a crash no longer leaves a broken thumbnail behind [4.0.0-rc.1]
- The full-size view preloads the original of the next photo when the previews are too small for the screen. It preloaded the small preview, so every photo had to load from scratch [#1192](https://github.com/bpatrik/pigallery2/issues/1192) [4.0.0-rc.1]
- Keys typed into a text field in the full-size view (e.g. one of an extension) no longer page or close it
- Searching for words that start with "and" or "or" works: `cat orange` was read as `cat or ange`, and `Anna Orsi` as `Anna or si`
- Open pages no longer reload once after the server (re)started, and the smallest thumbnail size stays the default one: the first loaded thumbnail mixed up the order of the configured thumbnail sizes
- The big map also shows photos taken exactly on the equator or the prime meridian (a latitude or longitude of 0) [#1254](https://github.com/bpatrik/pigallery2/issues/1254)
- The info panel shows the new details of the open photo after the gallery reloaded (e.g. after an upload), and a photo that disappears while it is open moves on to the next one instead of the first one
- A plain text password of an enforced user (`Users.enforcedUsers`) no longer resets the settings of the extensions at start
- With photos grouped by day, the blog of a day with few photos gets the full width of the page, instead of only the width of its photos [#1416](https://github.com/bpatrik/pigallery2/pull/1416)
- Very large "some of" searches (many items with a high minimum) are rejected with an error right away instead of overloading the server. Zip downloads and random links now show that error too
- The faces page shows a thumbnail for a person whose best rated face is on a video or has no face region (e.g. only a person tag): it is cut out of their best photo that has a region. A person without such a photo shows the person icon. [#1438](https://github.com/bpatrik/pigallery2/pull/1438)
- A face without a region (e.g. added by an extension) no longer breaks the folder, search or faces page that shows it [#1438](https://github.com/bpatrik/pigallery2/pull/1438)
- A typo in `orientation:` (e.g. `orientation:landscap`) no longer searches for portrait photos, upper case works (`orientation:Landscape`), and the search bar suggests both values [#1438](https://github.com/bpatrik/pigallery2/pull/1438)
- Videos are sorted together with the photos taken at the same time: they were off by the time zone (e.g. 2 hours). The time zone comes from the video itself (iPhones and some Samsung phones write it); videos without it stay as before. Exported or copied iPhone videos show when they were recorded, not when they were exported, by @PhilippMundhenk in [#1268](https://github.com/bpatrik/pigallery2/pull/1268) ([#1267](https://github.com/bpatrik/pigallery2/issues/1267))
- A date without a time zone in a sidecar file (`.xmp`) is read as the local time of the photo or video; it was shifted if the file itself had a time zone [#1268](https://github.com/bpatrik/pigallery2/pull/1268)
- A negated text or place search (e.g. `any-text!:Paris` or `position!:Paris`) no longer leaves out every photo that has no caption or no location. This also changes block queries of users: blocking a caption, a place or any text hid those photos too, and now only hides the ones that match, so check what your restricted users see. A plain text block or allow query now also matches titles. [#1162](https://github.com/bpatrik/pigallery2/pull/1162)
- A second schedule of the same job (e.g. "Indexing 2") no longer blocks saving the settings, and no longer resets all schedules at the next start
- A job with "Allow parallel run" always starts while another job runs. It was refused if the running job had that setting on, too
- Blocking `orientation:landscape` or `orientation:portrait` also hides square photos, as both searches find them
- A "some of" search (e.g. `2-of:(cat dog bird)`) works as a block query, for a user and for everyone: it made the login fail
- Choosing the default sorting or grouping of a folder or search again removes your saved choice, so it follows the settings again
- MySQL/MariaDB: the cover and the photo count of a folder also consider the photos that are more than one level below it. Already calculated ones are corrected when the folder changes, or after a DB reset
- Allow and block lists that can't be used (e.g. an invalid folder in them) no longer block the login: the user sees an empty gallery until they are fixed, and the log tells why. Admins get a notification if the global lists are broken
- A search result that is too big for the browser's storage no longer empties the whole client side cache and resets settings stored in the browser (e.g. the theme mode)
- Saving the settings no longer resets other settings to their defaults when `config.json` has an invalid value: nothing is saved, and the error says what to fix in the file by hand
- Deleting an extension no longer resets other settings to their defaults when `config.json` has an invalid value: it shows an error instead
- A live photo whose short video your browser can't play no longer shows "Error during loading the video." over the photo: the photo stays, without its LIVE badge
- The slideshow moves on from a video that can't be played instead of stopping there
- Going back to the gallery from another page (e.g. the albums) shows the same photos again: content above them that shows up later (e.g. of an extension) no longer moves the page down
- Behind a reverse proxy (e.g. nginx), requests no longer fail now and then with a 502 when the proxy reuses a connection that the server just closed
- The example nginx configs (Docker compose and the Nginx Proxy Manager guide) no longer rate limit thumbnails: scrolling fast through a big folder broke them with 429 errors. If you copied a config with rate limiting, add the new thumbnail `location` block to yours [4.0.0-rc.2]
- Reindexing clears what was removed from a photo or video (or its sidecar file): its caption, title, keywords, rating, faces, camera and GPS data, place and time zone stayed in the gallery and in searches before
- MySQL/MariaDB keep the GPS coordinates and the camera data (f-stop, exposure, focal length) exactly; they were rounded to 6 digits, which moved a photo on the map by up to about 10 m.
- The search suggestions show up while typing on keyboards that send no key events (e.g. Samsung's), not only now and then
- Taking a suggestion with the right arrow puts the cursor after it and scrolls a long search text there
- The insert arrow of a search suggestion only fills it in, without searching; Escape closes the suggestions; a suggestion picked with the arrow keys stays picked when more suggestions arrive from the server
- The search suggestions follow the dark mode, and the grey inline hint no longer shows mixed-up text while you pick a suggestion
- Enter in an empty search bar no longer lists every photo, and the search bar clears when you go back to a folder
- A search that starts with a group in brackets and ends with another one (e.g. `(keyword:a or keyword:b) and 2-of:(caption:c position:d)`) is understood as written; the brackets got mixed up before, which changed the grouping and cut off the last letter
- The face counts of the persons are updated after an extension button deletes or edits a photo (a person who lost their last face there stayed listed with the old count)
- The frame rate of videos is saved in the DB, so the info panel of the lightbox shows it ("fps").
- The Top Pick job shows the settings of the messengers that extensions add (e.g. the text of the sample extension's messenger); it only knew the messengers that existed when the app started [#1318](https://github.com/bpatrik/pigallery2/issues/1318)
- A search or album that is too large for the database (mostly a "some of" query with many items and a high minimum) now says so and how to make it smaller, instead of "Unknown server error"
- The login page and the password page of a sharing use the standard autofill field names (`username`, `current-password`), so password managers fill both the user name and the password instead of the user name only, by @drewbitt in [#1430](https://github.com/bpatrik/pigallery2/pull/1430) ([#1429](https://github.com/bpatrik/pigallery2/issues/1429))
- The info bar of a grid photo no longer leaves a line of the photo visible below it at some zoom levels
- Opening a photo that is cut by the bottom or top of the screen no longer makes the page jump: the lightbox opens from where the photo is
- Indexing logs a warning for a photo or video it can't read (e.g. a recording cut off by a dead battery, "moov atom not found"), instead of indexing it silently. The file still shows in the gallery [#1426](https://github.com/bpatrik/pigallery2/issues/1426)
- Indexing no longer fails a whole folder when a file is deleted during the scan or is a broken symlink: only that file is skipped
- The map in the info panel of a photo shows a pin again, not a big blue dot, also when the small map of the folder was not on the screen
- The map in the info panel follows the photo when you step to the next or previous photo, so its pin stays in the middle
- Users, sharings and albums that filter by a relative date (e.g. this day in earlier years) now show the current day's folders, counts, covers and faces, not the ones from the day they were first opened, by @peremunoz in [#1417](https://github.com/bpatrik/pigallery2/pull/1417) ([#1405](https://github.com/bpatrik/pigallery2/issues/1405))
- When the OIDC provider denies the access or the OIDC login fails, the login page says so instead of showing a raw error [#1422](https://github.com/bpatrik/pigallery2/issues/1422)
- Error messages no longer tell normal users where the photos are on the server or what the database error was (only the server log and developers see that)
- A new install with an empty photo folder shows an empty gallery instead of "Error during listing the directory" (the folder still has to stay non-empty once photos are indexed, so an unmounted drive can't wipe the gallery)
- On a phone, the top bar stays hidden while you drag the scroll handle (it came and went, which made it hard to stop at a photo) [4.0.0-rc.1]
- The timeline next to the scrollbar marks round years (e.g. 2010) where that year starts. With the newest photos first, the mark was at the end of 2014, so 2012 showed up below 2010 [4.0.0-rc.1]

</details>

<!-- TODO after this release: bump the Umbrel package (bpatrik/umbrel-apps branch add-pigallery2, getumbrel/umbrel-apps#6409) to this version
     and remove its note that the gallery shows an error until the Photos folder is connected (umbrel-app.yml: description and folderAccess note). -->

