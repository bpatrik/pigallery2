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
interface TestData {
  note: string;
}

describe('ElementComponent', () => {
  let fixture: ComponentFixture<ElementComponent>;
  let getElement: ReturnType<typeof vi.fn<(extensionId: string, path: string) => Promise<ExtensionElementClass>>>;
  // what every onInit() of a test element got, and whether its host was connected then
  let inits: { context: ExtensionClientContext, environment: TestEnvironment, connected: boolean }[];
  let destroyed: number;
  let styles: string | URL | undefined;
  let tag: string;
  // what every onChange() of a ChangingElement got
  let changes: string[];
  let failChange: boolean;

  class TestElement implements ExtensionElement<TestEnvironment, TestData> {
    readonly tag = tag;
    readonly template = '<p class="note"></p>';
    readonly styles = styles;
    protected root!: ShadowRoot;

    onInit(context: ExtensionClientContext, environment: TestEnvironment): void | Promise<void> {
      if (environment.fail) {
        throw new Error('onInit failed');
      }
      this.root = environment.root;
      environment.root.querySelector('.note')!.textContent = environment.note ?? '';
      inits.push({context, environment, connected: environment.root.host.isConnected});
    }

    onDestroy(): void {
      destroyed++;
    }
  }

  // shows its data
  class ChangingElement extends TestElement {
    onChange(data: TestData): void | Promise<void> {
      if (failChange) {
        throw new Error('onChange failed');
      }
      this.root.querySelector('.note')!.textContent = data.note;
      changes.push(data.note);
    }
  }

  beforeEach(async () => {
    inits = [];
    destroyed = 0;
    changes = [];
    failChange = false;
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

  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    // the promises of onInit and onChange
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  };
  const render = async (environment: Record<string, unknown> = {}, data?: TestData): Promise<void> => {
    fixture.componentRef.setInput('extensionId', 'ext');
    fixture.componentRef.setInput('module', 'client/popup.js');
    fixture.componentRef.setInput('environment', environment);
    fixture.componentRef.setInput('data', data);
    await settle();
  };
  const setData = async (data: TestData): Promise<void> => {
    fixture.componentRef.setInput('data', data);
    await settle();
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

  describe('with data', () => {
    beforeEach(() => {
      getElement.mockResolvedValue(ChangingElement as unknown as ExtensionElementClass);
    });

    it('should give onChange the data right after onInit, then every new one on the same element', async () => {
      const environment = {};
      await render(environment, {note: 'first'});
      const host = hosts()[0];
      expect(changes).toEqual(['first']);
      await setData({note: 'second'});

      expect(hosts()).toEqual([host]);
      expect(inits).toHaveLength(1);
      expect(destroyed).toBe(0);
      expect(changes).toEqual(['first', 'second']);
      expect(host.shadowRoot!.querySelector('.note')!.textContent).toBe('second');
    });

    it('should not call it for the same data, nor without data (e.g. a popup)', async () => {
      const data = {note: 'same'};
      await render({}, data);
      await setData(data);
      expect(changes).toEqual(['same']);

      await render({note: 'popup'});
      expect(changes).toEqual(['same']);
    });

    it('should wait for onInit, then give it only the newest data', async () => {
      let finishInit!: () => void;
      class SlowInit extends ChangingElement {
        override onInit(context: ExtensionClientContext, environment: TestEnvironment): Promise<void> {
          void super.onInit(context, environment);
          return new Promise(resolve => finishInit = resolve);
        }
      }
      getElement.mockResolvedValue(SlowInit as unknown as ExtensionElementClass);
      await render({}, {note: 'first'});
      await setData({note: 'second'});
      await setData({note: 'third'});
      expect(changes).toEqual([]);

      finishInit();
      await settle();
      expect(changes).toEqual(['third']);
    });

    it('should not overlap the calls: the next waits for the running one, and gets only the newest data', async () => {
      const finishChange: (() => void)[] = [];
      class SlowChange extends ChangingElement {
        override onChange(data: TestData): Promise<void> {
          void super.onChange(data);
          return new Promise(resolve => finishChange.push(resolve));
        }
      }
      getElement.mockResolvedValue(SlowChange as unknown as ExtensionElementClass);
      await render({}, {note: 'first'});
      await setData({note: 'second'});
      await setData({note: 'third'});
      expect(changes).toEqual(['first']);

      finishChange[0]();
      await settle();
      expect(changes).toEqual(['first', 'third']);
      // one that never settles stops only this element's updates
      await setData({note: 'fourth'});
      expect(changes).toEqual(['first', 'third']);
    });

    it('should remove the element if onChange fails, and try a new one with the next data', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await render({}, {note: 'first'});
      failChange = true;
      await setData({note: 'second'});

      expect(hosts()).toHaveLength(0);
      expect(destroyed).toBe(1);
      expect(fixture.nativeElement.querySelector('.alert-danger')).not.toBeNull();

      failChange = false;
      await setData({note: 'third'});
      expect(hosts()).toHaveLength(1);
      expect(inits).toHaveLength(2);
      expect(changes).toEqual(['first', 'third']);
      expect(fixture.nativeElement.querySelector('.alert-danger')).toBeNull();
    });

    it('should create a new element for another module', async () => {
      await render({}, {note: 'first'});
      fixture.componentRef.setInput('module', 'client/other.js');
      await settle();

      expect(getElement).toHaveBeenLastCalledWith('ext', 'client/other.js');
      expect(destroyed).toBe(1);
      expect(inits).toHaveLength(2);
      // the new element gets the data too
      expect(changes).toEqual(['first', 'first']);
    });
  });

  it('should show an error if the module could not be loaded, or onInit failed', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    getElement.mockRejectedValueOnce(new Error('not an element'));
    await render();

    expect(hosts()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('.alert-danger')).not.toBeNull();

    await render({fail: true});
    expect(hosts()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('.alert-danger')).not.toBeNull();
    expect(consoleError).toHaveBeenCalledTimes(2);
  });

  it('should tell the place once the element failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let failures = 0;
    fixture.componentInstance.failure.subscribe(() => failures++);
    await render({note: 'works'});
    expect(failures).toBe(0);

    await render({fail: true});
    expect(failures).toBe(1);
  });

  it('should show an error for an invalid tag, without onInit or onDestroy', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const invalid of ['div', 'Element-test', 'app-popup', '1-popup']) {
      tag = invalid;
      await render({note: invalid});
      expect(fixture.nativeElement.querySelector('.alert-danger'), invalid).not.toBeNull();
    }
    expect(inits).toHaveLength(0);
    expect(destroyed).toBe(0);
  });
});
