# Build with an AI agent

A coding agent (Claude Code, Codex, Cursor, Copilot, Junie, ...) can write an extension from a plain description,
e.g. *"a button that copies the photo to my photo frame's folder"*. To get it right, the agent needs to know the extension API
and its rules. PiGallery2 ships them as an **agent skill**: one file with what an agent must know, plus pointers to the
typings and the [reference](reference.md).

```mermaid
flowchart LR
  Y[You: what it should do] --> AG[AI agent]
  SK[pigallery2-extension skill] --> AG
  TY[Kit typings with comments] --> AG
  AG --> X[Your extension]
  X --> R{You review<br>and test it}
  R -->|feedback| AG
```

## Set it up

1. Create a folder for your extension (ideally inside the extensions folder of a test copy of PiGallery2)
   and install the extension kit there. It contains the typings and the skill:

    ```
    npm init -y
    npm install pigallery2-extension-kit
    ```

    No npm? Download [SKILL.md](https://raw.githubusercontent.com/bpatrik/pigallery2/master/extension/skills/pigallery2-extension/SKILL.md)
    instead.

2. Give the skill to your agent:

    | Agent | How |
    |---|---|
    | Claude Code | Copy `node_modules/pigallery2-extension-kit/skills/pigallery2-extension` to `.claude/skills/` in your extension folder. |
    | Agents that read `AGENTS.md` (Codex, Cursor, Copilot, Junie, ...) | Copy the skill folder to `.agents/skills/` if your agent supports skills; otherwise add this line to the `AGENTS.md` of your extension folder: `Before working on this extension, read node_modules/pigallery2-extension-kit/skills/pigallery2-extension/SKILL.md.` |
    | A chat (no files) | Paste the content of `SKILL.md` at the start of the chat. |

3. Describe what you want. Say who should use it (only you, every user, also people with a sharing link) and
   where its data should live. For example:

    > Write a PiGallery2 extension in plain JavaScript: a button on photos, only for admins, that copies the photo
    > into `/photos/frame`. Show an error in the popup if the copy fails. Explain how to install it.

## Before you use what it wrote

An extension runs with the full rights of the app, so read what the agent made before you install it on your real gallery:

- Test it on a copy of your gallery first ([Your first extension](first-extension.md) shows the edit-reload loop).
- Ask the agent to explain the code, and why each route has the role it has.
- Watch out for the words `DANGEROUS`, `_app`, `systemSession` and `minRole: null` in the code: they skip the app's checks.
  Ask the agent why it needs them.
- Check the app's log after loading it: the app logs everything it skipped, with the reason.

## For the agent

The skill is in the extension kit at `skills/pigallery2-extension/SKILL.md`, and in the PiGallery2 repository at
[`extension/skills/pigallery2-extension/SKILL.md`](https://github.com/bpatrik/pigallery2/blob/master/extension/skills/pigallery2-extension/SKILL.md).
The full API with comments is in the kit's `lib/backend/model/extension/IExtension.d.ts` and
`lib/common/entities/extension/IClientUIConfig.d.ts`; the rules and examples are in the [reference](reference.md).
