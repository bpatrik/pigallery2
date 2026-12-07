// The custom element popup of the e2e extension's 'popup-note' action: plain JS, no framework.
// The app sets `context` ({items, submit, close}); what submit() sends arrives as `data` in the handler.
// Its helper and stylesheet come from its assets folder (client/assets), with URLs relative to this module.
import {mediaText} from './assets/texts.js';

const styleUrl = new URL('./assets/note-popup.css', import.meta.url).href;

class NotePopup extends HTMLElement {
  set context(ctx) {
    this.ctx = ctx;
    const root = this.shadowRoot ?? this.attachShadow({mode: 'open'});
    root.innerHTML = `
      <link rel="stylesheet" href="${styleUrl}">
      <p class="media"></p>
      <label>Note <input name="note"></label>
      <button type="button" class="save">Save the note</button>
      <button type="button" class="cancel">Cancel</button>
      <p class="error" role="alert"></p>`;
    // user data with textContent, never innerHTML
    root.querySelector('.media').textContent = mediaText(ctx.items);
    const input = root.querySelector('input');
    const error = root.querySelector('.error');
    root.querySelector('.save').onclick = async () => {
      error.textContent = '';
      try {
        await ctx.submit({note: input.value});
      } catch (e) {
        error.textContent = 'The popup got: ' + e.message;
      }
    };
    root.querySelector('.cancel').onclick = () => ctx.close();
  }
}

customElements.define('e2e-ui-note-popup', NotePopup);
