import {Component, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ActivatedRoute, ParamMap, convertToParamMap} from '@angular/router';
import {BehaviorSubject} from 'rxjs';
import '../../../../../common/config/public/Config';
import {ExtensionClientContext, UIPageData, UIPageElement, UIPageEnvironment} from '../../../../../common/entities/extension/IClientUIConfig';
import {PiTitleService} from '../../../model/pi-title.service';
import {FrameComponent} from '../../frame/frame.component';
import {NotFoundComponent} from '../../not-found/not-found.component';
import {ExtensionContextService} from '../extension-context.service';
import {ExtensionElementClass, ExtensionModuleService} from '../extension-module.service';
import {ClientExtensionPage, ExtensionService} from '../extension.service';
import {PageComponent} from './page.component';

@Component({selector: 'app-frame', template: '<nav></nav><ng-content select="[body]" />'})
class FakeFrameComponent {
}

@Component({selector: 'app-not-found', template: ''})
class FakeNotFoundComponent {
}

describe('extension PageComponent', () => {
  const page = (id: string, name: string): ClientExtensionPage =>
    ({id, name, extensionId: 'Árvíz (tűrő)', key: 'Árvíz (tűrő)/' + id, element: id + '.mjs', when: {minRole: 1}} as ClientExtensionPage);
  const pages = signal<ClientExtensionPage[]>([]);
  const ready = signal(true);
  const loadFailed = signal(false);
  let params: BehaviorSubject<ParamMap>;
  let query: BehaviorSubject<ParamMap>;
  let setTitle: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<PageComponent>;
  let log: string[];
  let environments: UIPageEnvironment[];
  let failing: boolean;

  class TestElement implements UIPageElement {
    readonly tag = 'page-test-element';
    readonly template = '';

    onInit(_context: ExtensionClientContext, environment: UIPageEnvironment): void {
      if (failing) {
        throw new Error('onInit failed');
      }
      environments.push(environment);
      log.push('init');
    }

    onChange(data: UIPageData): void {
      log.push('change ' + data.params.toString());
    }

    onDestroy(): void {
      log.push('destroy');
    }
  }

  beforeEach(() => {
    pages.set([page('timeline', 'Idővonal'), page('map', '')]);
    ready.set(true);
    loadFailed.set(false);
    params = new BehaviorSubject(convertToParamMap({extensionId: 'Árvíz (tűrő)', pageId: 'timeline'}));
    query = new BehaviorSubject(convertToParamMap({}));
    setTitle = vi.fn();
    log = [];
    environments = [];
    failing = false;
    TestBed.configureTestingModule({
      providers: [
        {provide: ActivatedRoute, useValue: {paramMap: params, queryParamMap: query}},
        {provide: PiTitleService, useValue: {setTitle}},
        {provide: ExtensionService, useValue: {
          ready, loadFailed, findPage: (e: string, p: string) => pages().find(x => x.extensionId === e && x.id === p)
        }},
        {provide: ExtensionModuleService, useValue: {getElement: () => Promise.resolve(TestElement as unknown as ExtensionElementClass)}},
        {provide: ExtensionContextService, useValue: {create: () => ({} as ExtensionClientContext)}}
      ]
    });
    TestBed.overrideComponent(PageComponent, {
      remove: {imports: [FrameComponent, NotFoundComponent]}, add: {imports: [FakeFrameComponent, FakeNotFoundComponent]}
    });
    fixture = TestBed.createComponent(PageComponent);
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
  const find = (selector: string): Element | null => (fixture.nativeElement as HTMLElement).querySelector(selector);

  it('should show the element of the page below the navbar, with the name of the page in the title', async () => {
    query.next(convertToParamMap({year: '2024', tag: ['tó', 'hegy']}));
    await settle();
    expect(find('nav')).not.toBeNull();
    expect(find('page-test-element')).not.toBeNull();
    expect(log).toEqual(['init', 'change ' + new URLSearchParams([['year', '2024'], ['tag', 'tó'], ['tag', 'hegy']])]);
    expect(environments[0].place).toBe('page');
    expect(environments[0].path).toBe('/ext/%C3%81rv%C3%ADz%20%28t%C5%B1r%C5%91%29/timeline');
    expect(setTitle).toHaveBeenLastCalledWith('Idővonal');
  });

  it('should keep the element when only the params change, without the params of the app', async () => {
    await settle();
    query.next(convertToParamMap({year: '2023', sk: 'key', ln: 'hu', p: 'a.jpg'}));
    await settle();
    expect(log).toEqual(['init', 'change ', 'change year=2023']);
  });

  it('should destroy the element when another page opens and when the page is left', async () => {
    await settle();
    params.next(convertToParamMap({extensionId: 'Árvíz (tűrő)', pageId: 'map'}));
    await settle();
    expect(log).toEqual(['init', 'change ', 'destroy', 'init', 'change ']);
    expect(setTitle).toHaveBeenLastCalledWith('');
    fixture.destroy();
    expect(log.at(-1)).toBe('destroy');
    expect(log.filter(l => l === 'destroy')).toHaveLength(2);
  });

  it('should wait for the pages of the user, then show the page or "not found"', async () => {
    pages.set([]);
    ready.set(false);
    await settle();
    expect(find('app-spinner')).not.toBeNull();
    expect(find('app-not-found')).toBeNull();

    ready.set(true);
    await settle();
    expect(find('app-spinner')).toBeNull();
    expect(find('app-not-found')).not.toBeNull();
    expect(log).toEqual([]);
  });

  it('should show an error, not "not found", if the pages of the user could not be loaded', async () => {
    pages.set([]);
    loadFailed.set(true);
    await settle();
    expect(find('app-not-found')).toBeNull();
    expect(find('.alert-danger')).not.toBeNull();
  });

  it('should show an error below the navbar if the element fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    failing = true;
    await settle();
    expect(find('nav')).not.toBeNull();
    expect(find('.alert-danger')).not.toBeNull();
  });
});
