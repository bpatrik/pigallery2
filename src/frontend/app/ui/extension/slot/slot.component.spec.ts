import {ComponentFixture, TestBed} from '@angular/core/testing';
import {SlotComponent} from './slot.component';
import {ExtensionElementClass, ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import type {ClientExtensionSection} from '../extension.service';
import {
  ExtensionClientContext,
  ExtensionElement,
  ExtensionElementEnvironment
} from '../../../../../common/entities/extension/IClientUIConfig';

type TestEnvironment = ExtensionElementEnvironment & { folder?: string };

describe('SlotComponent', () => {
  let fixture: ComponentFixture<SlotComponent>;
  // per module: what happened to its elements
  let log: string[];

  // shows the folder of its environment, and follows it
  const elementOf = (name: string, fails = false): ExtensionElementClass => class implements ExtensionElement<TestEnvironment> {
    readonly tag = 'slot-test-' + name;
    readonly template = '<p></p>';

    onInit(_context: ExtensionClientContext, environment: TestEnvironment): void {
      if (fails) {
        throw new Error('onInit failed');
      }
      environment.root.querySelector('p')!.textContent = environment.folder ?? '';
      log.push(name + ' init ' + environment.folder);
    }

    onChange(environment: TestEnvironment): void {
      environment.root.querySelector('p')!.textContent = environment.folder ?? '';
      log.push(name + ' change ' + environment.folder);
    }

    onDestroy(): void {
      log.push(name + ' destroy');
    }
  } as unknown as ExtensionElementClass;

  const section = (id: string): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: 'client/' + id + '.mjs', placements: {gallery: {}}
  });

  beforeEach(async () => {
    log = [];
    await TestBed.configureTestingModule({
      imports: [SlotComponent],
      providers: [
        {
          provide: ExtensionModuleService, useValue: {
            getElement: (_extensionId: string, path: string) =>
              Promise.resolve(elementOf(path.replace(/^client\/|\.mjs$/g, ''), path.includes('broken')))
          }
        },
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({extensionId} as ExtensionClientContext)}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(SlotComponent);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const render = async (sections: ClientExtensionSection[], environment: Record<string, unknown>): Promise<void> => {
    fixture.componentRef.setInput('sections', sections);
    fixture.componentRef.setInput('environment', environment);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  // the tag and the text of each element that shows
  const shown = (): string[] => [...fixture.nativeElement.querySelectorAll('app-extension-element:not(.d-none)')]
    .map((e: HTMLElement) => [...e.querySelectorAll('*')].find(child => child.shadowRoot)!)
    .map((host: Element) => host.tagName.toLowerCase() + ': ' + host.shadowRoot!.querySelector('p')!.textContent);

  it('should show the elements of the sections in their order, with the environment', async () => {
    await render([section('about'), section('cloud')], {folder: 'trip'});

    expect(shown()).toEqual(['slot-test-about: trip', 'slot-test-cloud: trip']);
    expect(fixture.nativeElement.querySelector('[data-extension-section="ext/cloud"]')).not.toBeNull();
  });

  it('should keep the elements and give them a new environment', async () => {
    const sections = [section('about'), section('cloud')];
    await render(sections, {folder: 'trip'});
    await render(sections, {folder: 'lake'});

    expect(shown()).toEqual(['slot-test-about: lake', 'slot-test-cloud: lake']);
    expect(log).toEqual(['about init trip', 'cloud init trip', 'about change lake', 'cloud change lake']);
  });

  it('should remove only the element of a section that leaves, and create the one that comes', async () => {
    const environment = {folder: 'trip'};
    await render([section('about'), section('cloud')], environment);
    log = [];
    await render([section('cloud'), section('map')], environment);

    expect(shown()).toEqual(['slot-test-cloud: trip', 'slot-test-map: trip']);
    expect(log).toEqual(['about destroy', 'map init trip']);
  });

  it('should leave no trace of a failing element, and show the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await render([section('broken'), section('about')], {folder: 'trip'});
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();

    expect(shown()).toEqual(['slot-test-about: trip']);
    expect(fixture.nativeElement.querySelector('.alert')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-extension-section="ext/broken"]').classList).toContain('d-none');
    expect(console.error).toHaveBeenCalled();
  });

  it('should show nothing without sections', async () => {
    await render([], {folder: 'trip'});
    expect(fixture.nativeElement.querySelectorAll('app-extension-element')).toHaveLength(0);
  });
});
