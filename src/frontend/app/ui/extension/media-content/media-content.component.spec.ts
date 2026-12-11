import {ComponentFixture, TestBed} from '@angular/core/testing';
import {computed, signal} from '@angular/core';
import {MediaContentComponent} from './media-content.component';
import {ExtensionMediaContent} from './extension-media-content';
import type {ClientExtensionSection} from '../extension.service';
import {ExtensionElementClass, ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import {Media} from '../../gallery/Media';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {
  ExtensionClientContext,
  UIMediaContentElement,
  UIMediaContentEnvironment,
  UIMediaSectionData
} from '../../../../../common/entities/extension/IClientUIConfig';

describe('MediaContentComponent', () => {
  let fixture: ComponentFixture<MediaContentComponent>;
  let content: ExtensionMediaContent;
  let sections: ReturnType<typeof signal<ClientExtensionSection[]>>;
  let shownMedia: ReturnType<typeof signal<Media>>;
  // the environment and data every element got, by its module
  let environments: { module: string, environment: UIMediaContentEnvironment }[];
  let changes: { module: string, data: UIMediaSectionData }[];
  let destroyed: string[];
  let failing: string | null;
  let gaveUp: number;
  let stateChanges: number;
  let progress: number;

  const elementOf = (module: string): ExtensionElementClass => class implements UIMediaContentElement {
    readonly tag = 'content-test-' + module.replace(/\W/g, '');
    readonly template = '<video></video>';

    onInit(_context: ExtensionClientContext, environment: UIMediaContentEnvironment): void {
      if (failing === module) {
        throw new Error('onInit failed');
      }
      environments.push({module, environment});
    }

    onChange(data: UIMediaSectionData): void {
      changes.push({module, data});
    }

    onDestroy(): void {
      destroyed.push(module);
    }
  } as unknown as ExtensionElementClass;

  const section = (id: string): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: id, placements: {lightboxContent: {on: 'always'}}
  });
  const media = (name: string): Media => new Media(
    {name, directory: {name: 'trip', path: './'}, metadata: {size: {width: 400, height: 300}, creationDate: 0, fileSize: 1}} as MediaDTO,
    200, 150);
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    // the promises of loading the element and its onInit and onChange
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  };
  // the place shows the media: its input follows the media of the content
  const show = async (shownSections: ClientExtensionSection[], name?: string): Promise<void> => {
    if (name) {
      shownMedia.set(media(name));
      fixture.componentRef.setInput('gridMedia', shownMedia());
    }
    sections.set(shownSections);
    await settle();
  };
  const last = (): UIMediaContentEnvironment => environments[environments.length - 1].environment;
  const shownElements = (): string[] => [...fixture.nativeElement.querySelectorAll('[data-extension-section] > div > *')]
    .map((e: Element) => e.tagName.toLowerCase());

  beforeEach(async () => {
    environments = [];
    changes = [];
    destroyed = [];
    failing = null;
    gaveUp = 0;
    stateChanges = 0;
    progress = 0;
    await TestBed.configureTestingModule({
      imports: [MediaContentComponent],
      providers: [
        {provide: ExtensionModuleService, useValue: {getElement: (_id: string, module: string) => Promise.resolve(elementOf(module))}},
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({extensionId} as ExtensionClientContext)}}
      ]
    }).compileComponents();
    sections = signal<ClientExtensionSection[]>([]);
    shownMedia = signal(media('Árvíztűrő.mkv'));
    content = new ExtensionMediaContent('lightboxContent', sections, computed(() => shownMedia().media));
    fixture = TestBed.createComponent(MediaContentComponent);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('gridMedia', shownMedia());
    fixture.componentInstance.gaveUp.subscribe(() => gaveUp++);
    fixture.componentInstance.playerStateChange.subscribe(() => stateChanges++);
    fixture.componentInstance.playerProgress.subscribe(() => progress++);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should give the element its place, then the media and its thumbnail once', async () => {
    await show([section('player')]);

    expect(environments.map(e => [e.module, e.environment.place])).toEqual([['player', 'lightboxContent']]);
    expect(changes).toHaveLength(1);
    expect(changes[0].data.media.name).toBe('Árvíztűrő.mkv');
    expect(changes[0].data.thumbnailUrl).toBe(media('Árvíztűrő.mkv').getThumbnailPath());
    expect(fixture.nativeElement.querySelector('[data-extension-section="ext/player"] content-test-player')).not.toBeNull();
  });

  it('should show nothing while no element shows the media', async () => {
    await show([]);
    expect(shownElements()).toEqual([]);
  });

  it('should keep the registered <video>, and only a <video>', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await show([section('player')]);
    const video = document.createElement('video');
    last().registerPlayer(video);
    expect(content.player()).toBe(video);

    last().registerPlayer(document.createElement('div') as unknown as HTMLVideoElement);
    expect(content.player()).toBe(video);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it('should pass on the events of the registered <video>, and give it the loop setting', async () => {
    fixture.componentRef.setInput('loop', true);
    await show([section('player')]);
    const video = document.createElement('video');
    last().registerPlayer(video);
    await settle();
    expect(video.loop).toBe(true);
    // its state right away
    expect(stateChanges).toBe(1);
    for (const e of ['play', 'pause', 'volumechange']) {
      video.dispatchEvent(new Event(e));
    }
    video.dispatchEvent(new Event('timeupdate'));
    expect(stateChanges).toBe(4);
    expect(progress).toBe(1);

    fixture.componentRef.setInput('loop', false);
    await settle();
    expect(video.loop).toBe(false);
  });

  it('should hand the media to the next element when one gives up or fails, and tell the place', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    failing = 'broken';
    await show([section('first'), section('broken'), section('last')]);
    expect(shownElements()).toEqual(['content-test-first']);
    const first = last();
    first.giveUp();
    await settle();
    // the broken one failed in onInit: it gave up too
    expect(gaveUp).toBe(2);
    expect(shownElements()).toEqual(['content-test-last']);
    expect(fixture.nativeElement.querySelector('.alert')).toBeNull();

    // a late call of a removed element changes nothing
    first.giveUp();
    first.registerPlayer(document.createElement('video'));
    expect(gaveUp).toBe(2);
    expect(content.player()).toBeNull();
    expect(content.section()?.id).toBe('last');
  });

  it('should give every media a new element', async () => {
    const sameSections = [section('viewer')];
    await show(sameSections, 'first.tiff');
    await show(sameSections, 'second.tiff');
    expect(destroyed).toEqual(['viewer']);
    expect(changes.map(c => c.data.media.name)).toEqual(['first.tiff', 'second.tiff']);
    expect(environments).toHaveLength(2);
  });

  it('should remove the element and ignore its calls once the place is gone', async () => {
    await show([section('player')]);
    const environment = last();
    fixture.destroy();
    expect(destroyed).toEqual(['player']);
    environment.giveUp();
    expect(gaveUp).toBe(0);
    expect(content.section()?.id).toBe('player');
  });
});
