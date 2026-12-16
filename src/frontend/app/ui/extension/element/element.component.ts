import {Component, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild} from '@angular/core';
import {ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import {ExtensionElementInstance} from './extension-element-instance';

/**
 * Shows an element of an extension (see {@link ExtensionElementInstance}): `onInit` gets the `environment`,
 * `onChange` every new `data`. Another extension, module or environment is a new element; so is new data after a failure.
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
  /** What the place that shows the element gives `onInit` besides its `root`, e.g. the items of an action's popup. */
  readonly environment = input<Record<string, unknown>>({});
  /** What the place gives `onChange`, e.g. the open folder; none (and no `onChange`) in a popup. */
  readonly data = input<unknown>(undefined);
  /** A failed element leaves no trace instead of showing the error, e.g. in a section (the console has it). */
  readonly hideFailure = input(false);

  /** Emitted when the element fails (its code can't be loaded, or onInit or onChange throws); it is removed by then. */
  readonly failure = output<void>();

  /** The extension's code could not be loaded, or the element failed (in onInit or onChange). */
  readonly failed = signal(false);
  /** The error to show, if it failed. */
  readonly showFailure = computed((): boolean => this.failed() && !this.hideFailure());
  // a failed element that hides its failure takes no space
  readonly hidden = computed((): boolean => this.failed() && this.hideFailure());

  private extensionModuleService = inject(ExtensionModuleService);
  private extensionContextService = inject(ExtensionContextService);
  private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
  // counts up to create the element again after it failed
  private readonly retries = signal(0);
  private element: ExtensionElementInstance | null = null;

  constructor() {
    // creates the element
    effect((onCleanup) => {
      const extensionId = this.extensionId();
      const module = this.module();
      const environment = this.environment();
      this.retries();
      const element = new ExtensionElementInstance(`Extension ${extensionId}: ${module}`, (e) => {
        console.error(`Extension ${extensionId}: can't show the element of ${module}`, e);
        this.failed.set(true);
        this.failure.emit();
      });
      this.element = element;
      untracked(() => {
        this.failed.set(false);
        element.setData(this.data());
        void element.start(this.extensionModuleService.getElement(extensionId, module), () => this.container().nativeElement,
          this.extensionContextService.create(extensionId), environment);
      });
      onCleanup(() => element.destroy());
    });

    // gives it the new data; after a failure, new data tries again with a new element (e.g. the next photo)
    effect(() => {
      const data = this.data();
      untracked(() => {
        if (!this.failed()) {
          this.element?.setData(data);
        } else if (data !== undefined) {
          this.retries.update(r => r + 1);
        }
      });
    });
  }
}
