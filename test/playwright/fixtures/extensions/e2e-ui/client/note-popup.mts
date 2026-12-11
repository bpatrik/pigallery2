// The element popup of the e2e extension's 'popup-note' action: no framework.
// The default export is an ExtensionElement: the app adds <e2e-ui-note-popup> with the template and the styles in its
// Shadow DOM, then calls onInit with the extension's context (user, t(), api, ...) and the popup's environment
// (root, items, submit, close). What submit() sends arrives as `data` in the handler.
// Its helper and stylesheet come from its assets folder (client/assets), with URLs relative to this module.
import type {
  ExtensionClientContext,
  ExtensionElement,
  UIActionElementEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';
import type {NoteRun, PopupNote} from './types.mjs';
import {mediaText} from './assets/texts.mjs';

export default class NotePopup implements ExtensionElement<UIActionElementEnvironment<PopupNote>> {
  readonly tag = 'e2e-ui-note-popup';
  readonly template = `
    <p class="media"></p>
    <p><img class="badge" alt="Badge"> <span class="folder"></span></p>
    <p class="user"></p>
    <label><span class="label"></span> <input name="note" list="earlier-notes"></label>
    <datalist id="earlier-notes"></datalist>
    <button type="button" class="save">Save the note</button>
    <button type="button" class="cancel">Cancel</button>
    <p class="error" role="alert"></p>`;
  readonly styles = new URL('./assets/note-popup.css', import.meta.url);

  onInit(context: ExtensionClientContext, ui: UIActionElementEnvironment<PopupNote>): void {
    const find = <E extends Element>(selector: string): E => ui.root.querySelector<E>(selector)!;
    // user data with textContent, never in the template
    find('.media').textContent = mediaText(ui.items);
    find('.user').textContent = 'Signed in as ' + (context.user?.name ?? '');
    find('.label').textContent = context.t({de: 'Notiz', en: 'Note'});
    // the extension's media routes: an image and data of the media
    find<HTMLImageElement>('.badge').src = context.api.mediaUrl('/badge', ui.items[0], 'teal');
    context.api.getJson<{ folder: string }>(context.api.mediaPath('/media-info', ui.items[0])).then(info => {
      find('.folder').textContent = 'Folder: ' + info.folder;
    }).catch((e: Error) => context.toast.error('Could not load the media info: ' + e.message));
    // suggestions from the extension's own route
    context.api.getJson<NoteRun[]>('/runs').then(runs => {
      find('datalist').replaceChildren(...runs.map(r => Object.assign(document.createElement('option'), {value: r.note})));
    }).catch((e: Error) => context.toast.error('Could not load the earlier notes: ' + e.message));
    const input = find<HTMLInputElement>('input');
    const error = find('.error');
    find<HTMLButtonElement>('.save').onclick = async () => {
      error.textContent = '';
      try {
        await ui.submit({note: input.value});
      } catch (e) {
        error.textContent = 'The popup got: ' + (e as Error).message;
      }
    };
    find<HTMLButtonElement>('.cancel').onclick = () => ui.close();
  }
}
