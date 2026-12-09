import {Component, ElementRef, effect, inject, input, signal, untracked, viewChild} from '@angular/core';
import {ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import {ExtensionElement} from '../../../../../common/entities/extension/IClientUIConfig';

// a valid custom element name (lowercase, starts with a letter, has a '-'), so it can have a Shadow DOM; 'app-' is the app's own
const TAG = /^(?!app-)[a-z][a-z0-9._]*-[a-z0-9._-]*$/;

/**
 * Shows an element of an extension: loads its module, adds an element named after its `tag` with the `styles` and `template`
 * in its Shadow DOM, then calls `onInit(context, environment)`; on destroy `onDestroy()`, then removes it.
 * A new environment gets a new element.
 */
@Component({
  selector: 'app-extension-element',
  templateUrl: './element.component.html',
  styleUrl: './element.component.css'
})
export class ElementComponent {
  readonly extensionId = input.required<string>();
  /** The path of the element's client module, e.g. an action's `element`. */
  readonly module = input.required<string>();
  /** What the place that shows the element gives it besides its `root`, e.g. the items of an action's popup. */
  readonly environment = input<Record<string, unknown>>({});

  /** The extension's code could not be loaded, or the element failed to start. */
  readonly failed = signal(false);

  private extensionModuleService = inject(ExtensionModuleService);
  private extensionContextService = inject(ExtensionContextService);
  private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');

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
    effect((onCleanup) => {
      const extensionId = this.extensionId();
      const module = this.module();
      const environment = this.environment();
      let instance: ExtensionElement | null = null;
      let host: HTMLElement | null = null;
      let cancelled = false;
      untracked(() => this.failed.set(false));
      const destroy = (): void => {
        try {
          instance?.onDestroy?.();
        } catch (e) {
          console.error(`Extension ${extensionId}: onDestroy of ${module} failed`, e);
        }
        host?.remove();
        instance = host = null;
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
        await created.onInit?.(this.extensionContextService.create(extensionId), {...environment, root});
      }).catch((e: unknown) => {
        if (!cancelled) {
          console.error(`Extension ${extensionId}: can't show the element of ${module}`, e);
          destroy();
          this.failed.set(true);
        }
      });
      onCleanup(() => {
        cancelled = true;
        destroy();
      });
    });
  }
}
