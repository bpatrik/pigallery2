// The custom element popup of the e2e extension's 'popup-note' action: plain JS, no framework.
// The app sets `context` ({items, submit, close}); what submit() sends arrives as `data` in the handler.
class NotePopup extends HTMLElement {
  set context(ctx) {
    this.ctx = ctx;
    const root = this.shadowRoot ?? this.attachShadow({mode: 'open'});
    root.innerHTML = `
      <p class="media"></p>
      <label>Note <input name="note"></label>
      <button type="button" class="save">Save the note</button>
      <button type="button" class="cancel">Cancel</button>
      <p class="error" role="alert"></p>`;
    // user data with textContent, never innerHTML
    root.querySelector('.media').textContent = 'Media: ' + ctx.items.map(m => m.name).join(', ');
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
