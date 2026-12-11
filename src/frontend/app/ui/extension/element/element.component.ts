import {Component, ElementRef, computed, effect, inject, input, signal, untracked, viewChild} from '@angular/core';
import {ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import {ExtensionElement} from '../../../../../common/entities/extension/IClientUIConfig';

// a valid custom element name (lowercase, starts with a letter, has a '-'), so it can have a Shadow DOM; 'app-' is the app's own
const TAG = /^(?!app-)[a-z][a-z0-9._]*-[a-z0-9._-]*$/;

/** The element that is shown, as long as it is. */
interface ShownElement {
  instance: ExtensionElement;
  root: ShadowRoot;
  /** The environment it got last (without its root). */
  environment: Record<string, unknown>;
  /** Its onInit is done: it gets the new environments from now on. */
  ready: boolean;
  /** Logs the error, removes the element and shows the failure. */
  fail: (e: unknown) => void;
}

/**
 * Shows an element of an extension: loads its module, adds an element named after its `tag` with the `styles` and `template`
 * in its Shadow DOM, then calls `onInit(context, environment)`; on destroy `onDestroy()`, then removes it.
 * A new environment goes to the same element through `onChange(environment)`; an element without it is created again.
 * Another extension or module is always a new element.
 */
@Component({
  selector: 'app-extension-element',
  templateUrl: './element.component.html',
  styleUrl: './element.component.css',
  host: {'[class.d-none]': 'hidden()'}
})
export class ElementComponent {
  readonly extensionId = input.required<string>();
  /** The path of the element's client module, e.g. an action's `element`. */
  readonly module = input.required<string>();
  /** What the place that shows the element gives it besides its `root`, e.g. the items of an action's popup. */
  readonly environment = input<Record<string, unknown>>({});
  /** A failed element leaves no trace instead of showing the error, e.g. in a section (the console has it). */
  readonly hideFailure = input(false);

  /** The extension's code could not be loaded, or the element failed (in onInit or onChange). */
  readonly failed = signal(false);
  /** The error to show, if it failed. */
  readonly showFailure = computed((): boolean => this.failed() && !this.hideFailure());
  // a failed element that hides its failure takes no space
  readonly hidden = computed((): boolean => this.failed() && this.hideFailure());

  private extensionModuleService = inject(ExtensionModuleService);
  private extensionContextService = inject(ExtensionContextService);
  private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
  // counts up to create the element again: for a new environment, if it has no onChange
  private readonly generation = signal(0);
  private shown: ShownElement | null = null;
  // the environment when the element failed: another one tries again (e.g. the next photo)
  private failedEnvironment: Record<string, unknown> | null = null;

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

  constructor() {
    // creates the element, again for another extension or module, or when it can't follow its environment
    effect((onCleanup) => {
      const extensionId = this.extensionId();
      const module = this.module();
      this.generation();
      let instance: ExtensionElement | null = null;
      let host: HTMLElement | null = null;
      let cancelled = false;
      untracked(() => this.failed.set(false));
      this.failedEnvironment = null;
      const destroy = (): void => {
        this.shown = null;
        try {
          instance?.onDestroy?.();
        } catch (e) {
          console.error(`Extension ${extensionId}: onDestroy of ${module} failed`, e);
        }
        host?.remove();
        instance = host = null;
      };
      const fail = (e: unknown): void => {
        if (!cancelled) {
          console.error(`Extension ${extensionId}: can't show the element of ${module}`, e);
          destroy();
          this.failedEnvironment = untracked(this.environment);
          this.failed.set(true);
        }
      };
      this.extensionModuleService.getElement(extensionId, module).then(async (ElementClass) => {
        if (cancelled) {
          return;
        }
        const created = new ElementClass();
        if (typeof created.tag !== 'string' || !TAG.test(created.tag) || typeof created.template !== 'string') {
          throw new Error('An element needs a tag (a custom element name with a "-", not starting with "app-") and a template string');
        }
        instance = created;
        // not defined as a custom element: the tag is only a name, e.g. for themes
        host = document.createElement(created.tag);
        const root = host.attachShadow({mode: 'open'});
        // static markup of the extension's own code, like the rest of its module
        root.innerHTML = created.template;
        ElementComponent.addStyles(root, created.styles);
        // connected first, so onInit can focus or measure
        this.container().nativeElement.appendChild(host);
        const environment = untracked(this.environment);
        const shown: ShownElement = {instance: created, root, environment, ready: false, fail};
        this.shown = shown;
        await created.onInit?.(this.extensionContextService.create(extensionId), {...environment, root});
        if (this.shown === shown) {
          shown.ready = true;
          // what changed while onInit ran
          this.change();
        }
      }).catch(fail);
      onCleanup(() => {
        cancelled = true;
        destroy();
      });
    });

    // gives the shown element its new environment
    effect(() => {
      this.environment();
      untracked(() => this.change());
    });
  }

  /**
   * Gives the shown element the current environment if it has not got it yet: through its onChange,
   * or by creating it again without one. Waits for its onInit. A failed element is tried again.
   */
  private change(): void {
    const shown = this.shown;
    const environment = this.environment();
    if (this.failedEnvironment !== null && this.failedEnvironment !== environment) {
      this.generation.update(g => g + 1);
      return;
    }
    if (!shown?.ready || shown.environment === environment) {
      return;
    }
    shown.environment = environment;
    if (!shown.instance.onChange) {
      this.generation.update(g => g + 1);
      return;
    }
    try {
      Promise.resolve(shown.instance.onChange({...environment, root: shown.root})).catch(shown.fail);
    } catch (e) {
      shown.fail(e);
    }
  }
}
