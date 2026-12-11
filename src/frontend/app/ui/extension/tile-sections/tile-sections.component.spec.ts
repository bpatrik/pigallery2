import {ComponentFixture, TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {TileSectionsComponent} from './tile-sections.component';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionSection} from '../extension.service';
import {ExtensionElementClass, ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {Media} from '../../gallery/Media';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {
  ExtensionClientContext,
  UIMediaSectionData,
  UIMediaSectionElement,
  UIMediaSectionEnvironment
} from '../../../../../common/entities/extension/IClientUIConfig';

describe('TileSectionsComponent', () => {
  let fixture: ComponentFixture<TileSectionsComponent>;
  const tileSections = signal<ClientExtensionSection[]>([]);
  const user = signal<{ role: UserRoles } | null>({role: UserRoles.User});
  // what the elements got, by their module
  let inits: { module: string, place: string }[];
  let changes: { module: string, data: UIMediaSectionData }[];
  let destroyed: string[];
  let failing: string | null;

  const elementOf = (module: string): ExtensionElementClass => class implements UIMediaSectionElement {
    readonly tag = 'tile-test-' + module.replace(/\W/g, '');
    readonly template = '<button class="own">Rate</button>';

    onInit(_context: ExtensionClientContext, environment: UIMediaSectionEnvironment): void {
      if (failing === module) {
        throw new Error('onInit failed');
      }
      inits.push({module, place: environment.place});
    }

    onChange(data: UIMediaSectionData): void {
      changes.push({module, data});
    }

    onDestroy(): void {
      destroyed.push(module);
    }
  } as unknown as ExtensionElementClass;

  const section = (id: string, extra: Partial<ClientExtensionSection> = {}): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: id, placements: {mediaTile: {show: 'always'}}, ...extra
  });
  const media = (name: string, extra: Record<string, unknown> = {}): Media => new Media(
    {name, directory: {name: 'trip', path: './'}, metadata: {size: {width: 400, height: 300}, creationDate: 0, fileSize: 1, ...extra}} as MediaDTO,
    200, 150);
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    // the promises of loading the elements and their onInit and onChange
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  };
  const shown = (): (string | null)[] =>
    [...fixture.nativeElement.querySelectorAll('.extension-tile-section')].map((e: HTMLElement) => e.getAttribute('data-extension-section'));
  const hosts = (): HTMLElement[] => [...fixture.nativeElement.querySelectorAll('.extension-tile-section > div > *')];

  beforeEach(async () => {
    inits = [];
    changes = [];
    destroyed = [];
    failing = null;
    tileSections.set([]);
    user.set({role: UserRoles.User});
    await TestBed.configureTestingModule({
      imports: [TileSectionsComponent],
      providers: [
        {provide: ExtensionService, useValue: {mediaTileSections: tileSections}},
        {provide: AuthenticationService, useValue: {user}},
        {provide: ExtensionModuleService, useValue: {getElement: (_id: string, module: string) => Promise.resolve(elementOf(module))}},
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({extensionId} as ExtensionClientContext)}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(TileSectionsComponent);
    fixture.componentRef.setInput('gridMedia', media('lake.jpg', {rating: 4}));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should show only the sections whose when matches the media and the user', async () => {
    tileSections.set([
      section('rated', {when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}),
      section('unrated', {when: {metadata: [{field: 'rating', comparator: '<=', value: 1}]}}),
      section('videos', {when: {media: 'video'}}),
      section('admins', {when: {minRole: UserRoles.Admin}}),
      section('photos', {when: {media: 'photo'}})
    ]);
    await settle();
    expect(shown()).toEqual(['ext/rated', 'ext/photos']);

    user.set({role: UserRoles.Admin});
    await settle();
    expect(shown()).toEqual(['ext/rated', 'ext/admins', 'ext/photos']);
  });

  it('should give each element its place, then the media and the thumbnail of the tile, once', async () => {
    tileSections.set([section('badge')]);
    await settle();

    expect(inits).toEqual([{module: 'badge', place: 'mediaTile'}]);
    expect(changes).toHaveLength(1);
    expect(changes[0].data.media.name).toBe('lake.jpg');
    // the thumbnail the tile shows, of its size
    expect(changes[0].data.thumbnailUrl).toBe(media('lake.jpg').getThumbnailPath());
    expect(hosts()[0].tagName).toBe('TILE-TEST-BADGE');
    expect(hosts()[0].shadowRoot!.querySelector('.own')).not.toBeNull();
  });

  it('should show the hover sections only while the tile is hovered, and keep the always visible ones', async () => {
    tileSections.set([section('hover', {placements: {mediaTile: {}}}), section('always'), section('preview', {placements: {mediaTile: {show: 'hover'}}})]);
    await settle();
    expect(shown()).toEqual(['ext/always']);
    const always = hosts()[0];

    fixture.componentRef.setInput('hovered', true);
    await settle();
    expect(shown()).toEqual(['ext/hover', 'ext/always', 'ext/preview']);
    expect(inits.map(i => i.module)).toEqual(['always', 'hover', 'preview']);

    fixture.componentRef.setInput('hovered', false);
    await settle();
    expect(shown()).toEqual(['ext/always']);
    expect(destroyed.sort()).toEqual(['hover', 'preview']);
    // the same element all along
    expect(hosts()).toEqual([always]);
    expect(inits).toHaveLength(3);
  });

  it('should show no hover sections on a touch screen: a tap opens the photo, and the tile never learns that it was left', async () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({matches: query === '(hover: none)'})) as typeof window.matchMedia;
    try {
      fixture = TestBed.createComponent(TileSectionsComponent);
      fixture.componentRef.setInput('gridMedia', media('lake.jpg'));
      tileSections.set([section('preview', {placements: {mediaTile: {show: 'hover'}}}), section('always')]);
      fixture.componentRef.setInput('hovered', true);
      await settle();
      expect(shown()).toEqual(['ext/always']);
    } finally {
      window.matchMedia = matchMedia;
    }
  });

  it('should give the same element the new data of a reloaded media', async () => {
    tileSections.set([section('badge')]);
    await settle();
    fixture.componentRef.setInput('gridMedia', media('lake.jpg', {rating: 5}));
    await settle();

    expect(inits).toHaveLength(1);
    expect(changes.map(c => (c.data.media.metadata as { rating?: number }).rating)).toEqual([4, 5]);
  });

  it('should remove the elements with the tile', async () => {
    tileSections.set([section('badge'), section('other')]);
    await settle();
    fixture.destroy();
    expect(destroyed.sort()).toEqual(['badge', 'other']);
  });

  it('should hide a failing element without a trace and keep the others', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    failing = 'broken';
    tileSections.set([section('broken'), section('badge')]);
    await settle();

    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('.alert')).toBeNull();
    expect(hosts().map(h => h.tagName)).toEqual(['TILE-TEST-BADGE']);
    expect(inits.map(i => i.module)).toEqual(['badge']);
  });

  it('should take no space and create nothing without sections', async () => {
    fixture.componentRef.setInput('hovered', true);
    await settle();
    expect(fixture.nativeElement.children).toHaveLength(0);
  });
});
