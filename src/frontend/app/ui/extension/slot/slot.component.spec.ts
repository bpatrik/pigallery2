import {ComponentFixture, TestBed} from '@angular/core/testing';
import {SlotComponent} from './slot.component';
import {ExtensionElementClass, ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import type {ClientExtensionSection} from '../extension.service';
import {
  ExtensionClientContext,
  ExtensionElement,
  UIGallerySectionEnvironment
} from '../../../../../common/entities/extension/IClientUIConfig';

interface TestData {
  folder: string;
}

describe('SlotComponent', () => {
  let fixture: ComponentFixture<SlotComponent>;
  // per module: what happened to its elements
  let log: string[];

  // shows the folder of its data
  const elementOf = (name: string, fails = false): ExtensionElementClass => class implements ExtensionElement<UIGallerySectionEnvironment, TestData> {
    readonly tag = 'slot-test-' + name;
    readonly template = '<p></p>';
    private root!: ShadowRoot;

    onInit(_context: ExtensionClientContext, environment: UIGallerySectionEnvironment): void {
      if (fails) {
        throw new Error('onInit failed');
      }
      this.root = environment.root;
      log.push(name + ' init ' + environment.place);
    }

    onChange(data: TestData): void {
      this.root.querySelector('p')!.textContent = data.folder;
      log.push(name + ' change ' + data.folder);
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

  const render = async (sections: ClientExtensionSection[], data: TestData): Promise<void> => {
    fixture.componentRef.setInput('sections', sections);
    fixture.componentRef.setInput('place', 'gallery');
    fixture.componentRef.setInput('data', data);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  };
  // the tag and the text of each element that shows
  const shown = (): string[] => [...fixture.nativeElement.querySelectorAll('app-extension-element:not(.d-none)')]
    .map((e: HTMLElement) => [...e.querySelectorAll('*')].find(child => child.shadowRoot)!)
    .map((host: Element) => host.tagName.toLowerCase() + ': ' + host.shadowRoot!.querySelector('p')!.textContent);

  it('should show the elements of the sections in their order: onInit gets the place, onChange the data', async () => {
    await render([section('about'), section('cloud')], {folder: 'trip'});

    expect(shown()).toEqual(['slot-test-about: trip', 'slot-test-cloud: trip']);
    expect(fixture.nativeElement.querySelector('[data-extension-section="ext/cloud"]')).not.toBeNull();
    expect(log).toEqual(['about init gallery', 'cloud init gallery', 'about change trip', 'cloud change trip']);
  });

  it('should keep the elements and give them the new data', async () => {
    const sections = [section('about'), section('cloud')];
    await render(sections, {folder: 'trip'});
    await render(sections, {folder: 'lake'});

    expect(shown()).toEqual(['slot-test-about: lake', 'slot-test-cloud: lake']);
    expect(log.slice(4)).toEqual(['about change lake', 'cloud change lake']);
  });

  it('should remove only the element of a section that leaves, and create the one that comes', async () => {
    const data = {folder: 'trip'};
    await render([section('about'), section('cloud')], data);
    log = [];
    await render([section('cloud'), section('map')], data);

    expect(shown()).toEqual(['slot-test-cloud: trip', 'slot-test-map: trip']);
    expect(log).toEqual(['about destroy', 'map init gallery', 'map change trip']);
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
