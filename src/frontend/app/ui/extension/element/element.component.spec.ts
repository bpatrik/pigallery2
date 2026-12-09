import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ElementComponent} from './element.component';
import {ExtensionElementClass, ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import {
  ExtensionClientContext,
  ExtensionElement,
  ExtensionElementEnvironment
} from '../../../../../common/entities/extension/IClientUIConfig';

type TestEnvironment = ExtensionElementEnvironment & { note?: string, fail?: boolean };

describe('ElementComponent', () => {
  let fixture: ComponentFixture<ElementComponent>;
  let getElement: ReturnType<typeof vi.fn<(extensionId: string, path: string) => Promise<ExtensionElementClass>>>;
  // what every onInit() of a test element got, and whether its host was connected then
  let inits: { context: ExtensionClientContext, environment: TestEnvironment, connected: boolean }[];
  let destroyed: number;
  let styles: string | URL | undefined;
  let tag: string;

  class TestElement implements ExtensionElement<TestEnvironment> {
    readonly tag = tag;
    readonly template = '<p class="note"></p>';
    readonly styles = styles;

    onInit(context: ExtensionClientContext, environment: TestEnvironment): void {
      if (environment.fail) {
        throw new Error('onInit failed');
      }
      environment.root.querySelector('.note')!.textContent = environment.note ?? '';
      inits.push({context, environment, connected: environment.root.host.isConnected});
    }

    onDestroy(): void {
      destroyed++;
    }
  }

  beforeEach(async () => {
    inits = [];
    destroyed = 0;
    styles = undefined;
    tag = 'element-test-popup';
    getElement = vi.fn<(extensionId: string, path: string) => Promise<ExtensionElementClass>>(() =>
      Promise.resolve(TestElement as unknown as ExtensionElementClass));
    await TestBed.configureTestingModule({
      imports: [ElementComponent],
      providers: [
        {provide: ExtensionModuleService, useValue: {getElement}},
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({extensionId} as ExtensionClientContext)}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(ElementComponent);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const render = async (environment: Record<string, unknown> = {}): Promise<void> => {
    fixture.componentRef.setInput('extensionId', 'ext');
    fixture.componentRef.setInput('module', 'client/popup.js');
    fixture.componentRef.setInput('environment', environment);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const hosts = (): HTMLElement[] => [...fixture.nativeElement.querySelectorAll('element-test-popup')];

  it('should add the tag with the template in its Shadow DOM, then call onInit with the context and the environment', async () => {
    await render({note: 'Lake'});

    expect(getElement).toHaveBeenCalledWith('ext', 'client/popup.js');
    expect(hosts()).toHaveLength(1);
    expect(hosts()[0].shadowRoot!.querySelector('.note')!.textContent).toBe('Lake');
    expect(inits).toHaveLength(1);
    expect(inits[0].context.extensionId).toBe('ext');
    expect(inits[0].environment.root).toBe(hosts()[0].shadowRoot);
    expect(inits[0].connected).toBe(true);
    // only a name: the app defines no custom element
    expect(customElements.get('element-test-popup')).toBeUndefined();
  });

  it('should add the styles: CSS text as a style, a url as a stylesheet link', async () => {
    styles = 'p{color:red}';
    await render();
    expect(hosts()[0].shadowRoot!.querySelector('style')!.textContent).toBe('p{color:red}');

    styles = new URL('https://example.test/note.css');
    await render({note: 'new environment'});
    expect(hosts()[0].shadowRoot!.querySelector<HTMLLinkElement>('link[rel=stylesheet]')!.href).toBe('https://example.test/note.css');
  });

  it('should call onDestroy and remove the element on destroy, and replace it for a new environment', async () => {
    await render({note: 'first'});
    const old = hosts()[0];
    await render({note: 'second'});

    expect(old.isConnected).toBe(false);
    expect(destroyed).toBe(1);
    expect(hosts()).toHaveLength(1);
    expect(hosts()[0].shadowRoot!.querySelector('.note')!.textContent).toBe('second');

    const current = hosts()[0];
    fixture.destroy();
    expect(current.isConnected).toBe(false);
    expect(destroyed).toBe(2);
  });

  it('should show an error if the module could not be loaded, or onInit failed', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    getElement.mockRejectedValueOnce(new Error('not an element'));
    await render();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(hosts()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('.alert-danger')).not.toBeNull();

    await render({fail: true});
    // the failed onInit is noticed after the element was added
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
    expect(hosts()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('.alert-danger')).not.toBeNull();
    expect(consoleError).toHaveBeenCalledTimes(2);
  });

  it('should show an error for an invalid tag, without onInit or onDestroy', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const invalid of ['div', 'Element-test', 'app-popup', '1-popup']) {
      tag = invalid;
      await render({note: invalid});
      await new Promise(resolve => setTimeout(resolve));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.alert-danger'), invalid).not.toBeNull();
    }
    expect(inits).toHaveLength(0);
    expect(destroyed).toBe(0);
  });
});
