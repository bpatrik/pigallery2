import {TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {EXTENSION_MODULE_IMPORTER, ExtensionModuleService} from './extension-module.service';
import {ExtensionService} from './extension.service';
import {Config} from '../../../../common/config/public/Config';

describe('ExtensionModuleService', () => {
  let service: ExtensionModuleService;
  let importer: ReturnType<typeof vi.fn<(url: string) => Promise<unknown>>>;
  // custom element definitions are global: every test defines its own tags
  let tagCount = 0;
  const newTag = (): string => 'module-test-' + (++tagCount);
  const define = (tag: string): void => customElements.define(tag, class extends HTMLElement {
  });

  const urls = new Map<string, string[]>([
    ['ext', ['/extension/ext/ui/files/client/a.js?v=1', '/extension/ext/ui/files/client/b.js?v=2']],
    ['other', ['/extension/other/ui/files/index.js?v=3']]
  ]);

  beforeEach(() => {
    importer = vi.fn<(url: string) => Promise<unknown>>(() => Promise.resolve({}));
    TestBed.configureTestingModule({
      providers: [
        {provide: EXTENSION_MODULE_IMPORTER, useValue: importer},
        {provide: ExtensionService, useValue: {moduleUrls: signal(urls)}}
      ]
    });
    service = TestBed.inject(ExtensionModuleService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should load every module of the extension once, from the api url, and wait for the element', async () => {
    const tag = newTag();
    importer.mockImplementation(url => {
      if (url.endsWith('b.js?v=2')) {
        define(tag);
      }
      return Promise.resolve({});
    });

    await service.whenElementDefined('ext', tag);
    await service.whenElementDefined('ext', tag);

    expect(importer.mock.calls.map(c => c[0])).toEqual([
      Config.Server.getApiUrl('/extension/ext/ui/files/client/a.js?v=1'),
      Config.Server.getApiUrl('/extension/ext/ui/files/client/b.js?v=2')
    ]);
    expect(importer.mock.calls[0][0]).toMatch(/^\/.*\/extension\/ext\/ui\/files\/client\/a\.js\?v=1$/);
  });

  it('should reject if a module fails, and not load it again', async () => {
    importer.mockImplementation(url => url.includes('a.js') ? Promise.reject(new Error('404')) : Promise.resolve({}));

    await expect(service.whenElementDefined('ext', newTag())).rejects.toThrow('404');
    await expect(service.whenElementDefined('ext', newTag())).rejects.toThrow('404');
    expect(importer).toHaveBeenCalledTimes(2); // a.js and b.js, once each
  });

  it('should load only the modules of the element\'s extension, so a failing extension does not break another one', async () => {
    const tag = newTag();
    importer.mockImplementation(url => {
      if (url.includes('/other/')) {
        return Promise.reject(new Error('broken extension'));
      }
      if (url.endsWith('b.js?v=2')) {
        define(tag);
      }
      return Promise.resolve({});
    });

    await expect(service.whenElementDefined('other', newTag())).rejects.toThrow('broken extension');
    await service.whenElementDefined('ext', tag);

    expect(importer.mock.calls.map(c => c[0]).filter(u => u.includes('/other/'))).toHaveLength(1);
    expect(importer).toHaveBeenCalledTimes(3);
  });

  it('should reject if the element is not defined in time', async () => {
    vi.useFakeTimers();
    const tag = newTag();
    const result = service.whenElementDefined('other', tag);
    const check = expect(result).rejects.toThrow(`<${tag}> was not defined`);

    await vi.advanceTimersByTimeAsync(ExtensionModuleService.ELEMENT_TIMEOUT_MS);

    await check;
  });

  it('should load nothing for an extension without modules, and still wait for the element', async () => {
    const tag = newTag();
    define(tag);
    await service.whenElementDefined('unknown', tag);
    expect(importer).not.toHaveBeenCalled();
  });
});
