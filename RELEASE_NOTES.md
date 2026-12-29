<!--
Release notes of the next release, written while working on it (see AGENTS.md "Release notes").
Admins read this file in the app ("What's new" popup, about page; from the first heading on, without empty sections);
the release checklist turns it into the GitHub release (it adds New contributors and the Full Changelog link).
Write for users, keep it short, link issues and PRs in full: [#1234](https://github.com/bpatrik/pigallery2/issues/1234).
End every new or reworded line with the version in package.json, e.g. ` [3.9.4-edge]`: edge opens the popup when there are lines
newer than the version the admin confirmed. The app hides these tags; the release checklist removes them.
-->

## Breaking changes

## Main new features

## Under the hood

## Further changes

## Bug fixes

- Line breaks and special characters in XMP titles and captions no longer show as codes like `&#xA;`; a full reindex updates photos already in the gallery [#1520](https://github.com/bpatrik/pigallery2/issues/1520) [4.0.1-edge]
- Folder tiles have about the same size on every screen (a tablet in portrait shows 4 per row instead of 2 huge ones), and the grid size menu scales them too [#1515](https://github.com/bpatrik/pigallery2/issues/1515) [4.0.1-edge]

<!-- TODO left from 4.0.0: bump the Umbrel package (bpatrik/umbrel-apps branch add-pigallery2, getumbrel/umbrel-apps#6409) to 4.0.0
     and remove its note that the gallery shows an error until the Photos folder is connected (umbrel-app.yml: description and folderAccess note). -->
