import {Injectable, InjectionToken, inject} from '@angular/core';
import {Config} from '../../../../common/config/public/Config';
import {ExtensionService} from './extension.service';

/**
 * Imports an extension's client module from its url. A token, so tests can fake the browser's `import()`.
 */
export const EXTENSION_MODULE_IMPORTER = new InjectionToken<(url: string) => Promise<unknown>>('EXTENSION_MODULE_IMPORTER', {
  providedIn: 'root',
  // a runtime url: the bundler must leave it to the browser
  factory: () => (url: string) => import(/* @vite-ignore */ url)
});

/**
 * Loads the client modules of extensions: each once per page, the first time one of the extension's elements is needed.
 */
@Injectable({
  providedIn: 'root'
})
export class ExtensionModuleService {
  /** How long an element may take to be defined after its extension's modules loaded. */
  public static readonly ELEMENT_TIMEOUT_MS = 10000;

  private importer = inject(EXTENSION_MODULE_IMPORTER);
  private extensionService = inject(ExtensionService);
  // per url; a failed module stays failed until the page is reloaded
  private readonly modules = new Map<string, Promise<unknown>>();

  /**
   * Loads the modules of the extension and waits until the custom element is defined.
   * Rejects if a module fails to load or the element is not defined in time.
   */
  public async whenElementDefined(extensionId: string, tag: string): Promise<void> {
    await Promise.all((this.extensionService.moduleUrls().get(extensionId) ?? []).map(url => this.load(url)));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`The element <${tag}> was not defined by the modules of the extension ${extensionId}`)),
        ExtensionModuleService.ELEMENT_TIMEOUT_MS);
    });
    try {
      await Promise.race([customElements.whenDefined(tag), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private load(url: string): Promise<unknown> {
    let module = this.modules.get(url);
    if (!module) {
      module = this.importer(Config.Server.getApiUrl(url));
      this.modules.set(url, module);
    }
    return module;
  }
}
