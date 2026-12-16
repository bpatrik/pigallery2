# pigallery2-extension-kit

Types and helpers for writing [PiGallery2](https://github.com/bpatrik/pigallery2) extensions.

- **Docs:** [Extensions](https://bpatrik.github.io/pigallery2/development/extensions/): a short overview,
  a [first extension tutorial](https://bpatrik.github.io/pigallery2/development/extensions/first-extension/)
  and the [reference](https://bpatrik.github.io/pigallery2/development/extensions/reference/).
- **Types:** `lib/backend/model/extension/IExtension.d.ts` (the server API) and
  `lib/common/entities/extension/IClientUIConfig.d.ts` (buttons, popups, browser code), with full comments.
- **AI agents:** `skills/pigallery2-extension/SKILL.md` teaches a coding agent the API and its rules,
  see [Build with an AI agent](https://bpatrik.github.io/pigallery2/development/extensions/ai-agents/).

## For PiGallery2 maintainers

This folder of the app's repository holds the kit's sources.
`npm run build-extension-interface` builds the package content here (`lib/`, `index.js`, `index.d.ts`).
CI publishes it to npm with the app's version (see "Releasing" in the [contribution guide](../docs/development/contributing.md)),
so the `version` in this `package.json` is not maintained by hand.
