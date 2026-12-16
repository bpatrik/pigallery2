import {
  ExtensionClientContext,
  ExtensionElement,
  ExtensionElementEnvironment
} from '../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionElementClass} from '../extension-module.service';

// a valid custom element name (lowercase, starts with a letter, has a '-'), so it can have a Shadow DOM; 'app-' is the app's own
const TAG = /^(?!app-)[a-z][a-z0-9._]*-[a-z0-9._-]*$/;

/**
 * One shown element of an extension, from its creation to its removal: adds an element named after its `tag` with
 * the `styles` and `template` in its Shadow DOM, calls `onInit(context, environment)`, then `onChange(data)` with every
 * new data, one call after the other, and `onDestroy()` at the end. Knows nothing of Angular: `ElementComponent` drives it.
 */
export class ExtensionElementInstance {
  private instance: ExtensionElement<ExtensionElementEnvironment, unknown> | null = null;
  private host: HTMLElement | null = null;
  // onInit is done: the data can go to onChange
  private ready = false;
  // an onChange runs: the next one waits for it
  private changing = false;
  private destroyed = false;
  // the newest data that onChange didn't get yet
  private pending: { data: unknown } | null = null;
  private lastData: unknown = undefined;

  /**
   * @param name - names the element in the console, e.g. 'Extension my-ext: client/popup.mjs'
   * @param onFail - called once if the element fails (its code, `onInit` or `onChange`); it is removed by then
   */
  constructor(private readonly name: string, private readonly onFail: (e: unknown) => void) {
  }

  private static addStyles(root: ShadowRoot, styles: ExtensionElement['styles']): void {
    if (styles instanceof URL) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = styles.href;
      root.prepend(link);
    } else if (typeof styles === 'string') {
      const style = document.createElement('style');
      style.textContent = styles;
      root.prepend(style);
    }
  }

  /**
   * Creates the element in `container` once its class is loaded, calls its `onInit`, then gives it the data it got so far.
   * @param environment - what `onInit` gets besides the `root`
   */
  async start(elementClass: Promise<ExtensionElementClass>, container: () => HTMLElement,
              context: ExtensionClientContext, environment: Record<string, unknown>): Promise<void> {
    try {
      const ElementClass = await elementClass;
      if (this.destroyed) {
        return;
      }
      const created = new ElementClass() as ExtensionElement<ExtensionElementEnvironment, unknown>;
      if (typeof created.tag !== 'string' || !TAG.test(created.tag) || typeof created.template !== 'string') {
        throw new Error('An element needs a tag (a custom element name with a "-", not starting with "app-") and a template string');
      }
      this.instance = created;
      // not defined as a custom element: the tag is only a name, e.g. for themes
      this.host = document.createElement(created.tag);
      const root = this.host.attachShadow({mode: 'open'});
      // static markup of the extension's own code, like the rest of its module
      root.innerHTML = created.template;
      ExtensionElementInstance.addStyles(root, created.styles);
      // connected first, so onInit can focus or measure
      container().appendChild(this.host);
      await created.onInit?.(context, {...environment, root});
      if (this.destroyed) {
        return;
      }
      this.ready = true;
    } catch (e) {
      this.fail(e);
      return;
    }
    await this.flush();
  }

  /**
   * Gives the element new data through its `onChange`: right away, or once its `onInit` or its running `onChange` is done.
   * Only the newest data counts. `undefined` (a place without data, e.g. a popup) and the same data again are ignored.
   */
  setData(data: unknown): void {
    if (data === undefined || data === this.lastData) {
      return;
    }
    this.lastData = data;
    this.pending = {data};
    void this.flush();
  }

  /** Calls `onDestroy` and removes the element; it gets nothing after this. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    try {
      this.instance?.onDestroy?.();
    } catch (e) {
      console.error(`${this.name}: onDestroy failed`, e);
    }
    this.host?.remove();
    this.instance = this.host = null;
  }

  private async flush(): Promise<void> {
    if (!this.ready || this.changing) {
      return;
    }
    this.changing = true;
    try {
      while (this.pending && !this.destroyed) {
        const {data} = this.pending;
        this.pending = null;
        await this.instance?.onChange?.(data);
      }
    } catch (e) {
      this.fail(e);
    } finally {
      this.changing = false;
    }
  }

  private fail(e: unknown): void {
    if (this.destroyed) {
      return;
    }
    this.destroy();
    this.onFail(e);
  }
}
