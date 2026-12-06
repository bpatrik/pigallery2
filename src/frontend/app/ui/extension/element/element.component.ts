import {Component, ElementRef, effect, inject, input, signal, untracked, viewChild} from '@angular/core';
import {ExtensionModuleService} from '../extension-module.service';

/** A custom element of an extension: the app sets its `context`. */
type ExtensionElement = HTMLElement & { context?: unknown };

/**
 * Shows a custom element of an extension: loads the extension's modules, creates the element,
 * sets its `context` (again whenever it changes) and removes the element on destroy.
 */
@Component({
  selector: 'app-extension-element',
  templateUrl: './element.component.html',
  styleUrl: './element.component.css'
})
export class ElementComponent {
  readonly extensionId = input.required<string>();
  readonly tag = input.required<string>();
  readonly context = input.required<unknown>();

  /** The extension's code could not be loaded. */
  readonly failed = signal(false);

  private extensionModuleService = inject(ExtensionModuleService);
  private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
  private readonly element = signal<ExtensionElement | null>(null);

  constructor() {
    effect((onCleanup) => {
      const extensionId = this.extensionId();
      const tag = this.tag();
      let created: ExtensionElement | null = null;
      let cancelled = false;
      untracked(() => {
        this.failed.set(false);
        this.element.set(null);
      });
      this.extensionModuleService.whenElementDefined(extensionId, tag).then(() => {
        if (cancelled) {
          return;
        }
        created = document.createElement(tag) as ExtensionElement;
        // the context is there before the element is connected
        created.context = untracked(this.context);
        this.container().nativeElement.appendChild(created);
        this.element.set(created);
      }).catch((e: unknown) => {
        if (!cancelled) {
          console.error(`Extension ${extensionId}: can't show <${tag}>`, e);
          this.failed.set(true);
        }
      });
      onCleanup(() => {
        cancelled = true;
        created?.remove();
      });
    });

    effect(() => {
      const element = this.element();
      const context = this.context();
      if (element && element.context !== context) {
        element.context = context;
      }
    });
  }
}
