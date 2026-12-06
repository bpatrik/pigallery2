import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ElementComponent} from './element.component';
import {ExtensionModuleService} from '../extension-module.service';

describe('ElementComponent', () => {
  let fixture: ComponentFixture<ElementComponent>;
  let whenElementDefined: ReturnType<typeof vi.fn<(extensionId: string, tag: string) => Promise<void>>>;
  // what the test element saw when it was connected, and every context it got
  let connectedWith: unknown[];
  let contexts: unknown[];

  class TestElement extends HTMLElement {
    private ctx: unknown;

    set context(ctx: unknown) {
      this.ctx = ctx;
      contexts.push(ctx);
    }

    get context(): unknown {
      return this.ctx;
    }

    connectedCallback(): void {
      connectedWith.push(this.ctx);
    }
  }

  if (!customElements.get('element-test-popup')) {
    customElements.define('element-test-popup', TestElement);
  }

  beforeEach(async () => {
    connectedWith = [];
    contexts = [];
    whenElementDefined = vi.fn<(extensionId: string, tag: string) => Promise<void>>(() => Promise.resolve());
    await TestBed.configureTestingModule({
      imports: [ElementComponent],
      providers: [{provide: ExtensionModuleService, useValue: {whenElementDefined}}]
    }).compileComponents();
    fixture = TestBed.createComponent(ElementComponent);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const render = async (context: unknown, tag = 'element-test-popup'): Promise<void> => {
    fixture.componentRef.setInput('extensionId', 'ext');
    fixture.componentRef.setInput('tag', tag);
    fixture.componentRef.setInput('context', context);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const element = (): TestElement | null => fixture.nativeElement.querySelector('element-test-popup');

  it('should create the element with its context, update the context and remove the element on destroy', async () => {
    const first = {n: 1};
    await render(first);

    expect(whenElementDefined).toHaveBeenCalledWith('ext', 'element-test-popup');
    expect(element()).not.toBeNull();
    // the context was there before the element was connected, and was set only once
    expect(connectedWith).toEqual([first]);
    expect(contexts).toEqual([first]);

    const second = {n: 2};
    await render(second);
    expect(element()!.context).toBe(second);
    expect(contexts).toEqual([first, second]);

    const created = element()!;
    fixture.destroy();
    expect(created.isConnected).toBe(false);
  });

  it('should show an error if the extension code could not be loaded', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    whenElementDefined.mockRejectedValue(new Error('timeout'));

    await render({});
    await fixture.whenStable();
    fixture.detectChanges();

    expect(element()).toBeNull();
    expect(fixture.nativeElement.querySelector('.alert-danger')).not.toBeNull();
    expect(consoleError).toHaveBeenCalled();
  });
});
