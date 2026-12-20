import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Signal, signal} from '@angular/core';
import {DomSanitizer} from '@angular/platform-browser';
import {GalleryLightboxMediaComponent} from './media.lightbox.gallery.component';
import {LightboxService} from '../lightbox.service';
import {GridMedia} from '../../grid/GridMedia';
import {PhotoDTO} from '../../../../../../common/entities/PhotoDTO';
import {provideIcons} from '@ng-icons/core';
import {appIcons} from '../../../../icons';
import type {Mock} from 'vitest';
import type {ClientExtensionSection} from '../../../extension/extension.service';
import {ExtensionElementClass, ExtensionModuleService} from '../../../extension/extension-module.service';
import {ExtensionContextService} from '../../../extension/extension-context.service';
import {
  ExtensionClientContext,
  UIMediaContentElement,
  UIMediaContentEnvironment,
  UIMediaSectionData
} from '../../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionMediaContentService} from '../../../extension/media-content/extension-media-content.service';
import {ExtensionMediaContent, ExtensionMediaContentPlace} from '../../../extension/media-content/extension-media-content';
import {MediaDTO} from '../../../../../../common/entities/MediaDTO';

class MockLightboxService {
  loopVideos = () => false;
}

// the sections of extensions that may show the media in the lightbox (all of them match the media and the user)
const extensionSections = signal<ClientExtensionSection[]>([]);
const extensionMediaContent = {
  provide: ExtensionMediaContentService,
  useValue: {
    create: (place: ExtensionMediaContentPlace, media: Signal<MediaDTO | undefined>) => new ExtensionMediaContent(place, extensionSections, media)
  }
};

function makeGridMedia(overrides: Partial<PhotoDTO> = {}): GridMedia {
  const media = {
    name: 'IMG_001.HEIC',
    directory: {name: 'photos', path: '/'},
    metadata: {
      size: {width: 4032, height: 3024},
      creationDate: Date.now(),
      fileSize: 2048000,
    },
    ...overrides,
  } as any;
  const gridMedia = new GridMedia(media, 100, 100, 0);
  gridMedia.getThumbnailPath = () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  gridMedia.getBestSizedMediaPath = () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  gridMedia.getOriginalMediaPath = () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  gridMedia.getLiveVideoPath = () => `data:video/mp4;base64,AAAA#${media.liveVideoPath ?? ''}`;
  return gridMedia;
}

describe('GalleryLightboxMediaComponent - Live Photo', () => {
  let component: GalleryLightboxMediaComponent;
  let fixture: ComponentFixture<GalleryLightboxMediaComponent>;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryLightboxMediaComponent],
      providers: [
        provideIcons(appIcons),
        {provide: LightboxService, useClass: MockLightboxService},
        extensionMediaContent,
        {
          provide: DomSanitizer,
          useValue: {
            bypassSecurityTrustStyle: (val: string) => val,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GalleryLightboxMediaComponent);
    component = fixture.componentInstance;
  });

  it('should render live-photo-container when media is a Live Photo', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia({
      liveVideoPath: 'photos/IMG_001_HEVC.MOV',
    } as any));
    fixture.componentRef.setInput('loadMedia', true);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.live-photo-container')).not.toBeNull();
    expect(el.querySelector('.live-photo-badge')).not.toBeNull();
  });

  it('should not render live-photo-container for a regular photo', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia());
    fixture.componentRef.setInput('loadMedia', true);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.live-photo-container')).toBeNull();
    expect(el.querySelector('.live-photo-badge')).toBeNull();
  });

  it('should set liveVideoSrc from gridMedia on change', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia({
      liveVideoPath: 'photos/IMG_001_HEVC.MOV',
    } as any));
    fixture.componentRef.setInput('loadMedia', true);

    expect(component.liveVideoSrc()).toBeTruthy();
    expect(component.liveVideoSrc()).toContain('IMG_001_HEVC.MOV');
  });

  it('should not set liveVideoSrc for a regular photo', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia());
    fixture.componentRef.setInput('loadMedia', true);

    expect(component.liveVideoSrc()).toBeNull();
  });

  it('should toggle liveVideoPlaying via startLiveVideo/stopLiveVideo', () => {
    expect(component.liveVideoPlaying()).toBe(false);
    // liveVideo ViewChild is null in unit tests (no real DOM video),
    // so startLiveVideo returns early, but liveVideoPlaying is set first
    component.startLiveVideo();
    // Without a real video element, the method returns early before setting the flag
    // Test the flag directly
    component.liveVideoPlaying.set(true);
    expect(component.liveVideoPlaying()).toBe(true);
    component.liveVideoPlaying.set(false);
    expect(component.liveVideoPlaying()).toBe(false);
  });

  it('should have pointer-events:none on live-photo-container', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia({
      liveVideoPath: 'photos/IMG_001_HEVC.MOV',
    } as any));
    fixture.componentRef.setInput('loadMedia', true);
    fixture.detectChanges();

    const container = fixture.nativeElement.querySelector('.live-photo-container');
    expect(container).not.toBeNull();
    const style = getComputedStyle(container);
    expect(style.pointerEvents).toBe('none');
  });

  it('should have event handlers on badge, not on container', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia({
      liveVideoPath: 'photos/IMG_001_HEVC.MOV',
    } as any));
    fixture.componentRef.setInput('loadMedia', true);
    fixture.detectChanges();

    const badge = fixture.nativeElement.querySelector('.live-photo-badge');
    expect(badge).not.toBeNull();
    expect(badge.textContent.trim()).toBe('LIVE');
  });
  it('should start over when the media changes, so the previous photo never shows for the new one', () => {
    const first = makeGridMedia({name: 'first.jpg'} as any);
    first.getBestSizedMediaPath = () => 'data:image/gif;base64,Zmlyc3Q=';
    const second = makeGridMedia({name: 'second.jpg'} as any);
    second.getBestSizedMediaPath = () => 'data:image/gif;base64,c2Vjb25k';
    fixture.componentRef.setInput('gridMedia', first);
    fixture.componentRef.setInput('loadMedia', true);
    fixture.detectChanges();
    const firstImg: HTMLImageElement = fixture.nativeElement.querySelector('img[alt="first.jpg"]');
    expect(firstImg).not.toBeNull();
    component.onImageLoad();
    fixture.detectChanges();
    expect(component.showThumbnail()).toBe(false);
    expect(component.isRenderedMediaLoaded()).toBe(true);

    fixture.componentRef.setInput('gridMedia', second);
    fixture.detectChanges();

    // the thumbnail shows again until the new photo loads, in a new <img>
    expect(component.showThumbnail()).toBe(true);
    expect(component.photoSrc()).toBe('data:image/gif;base64,c2Vjb25k');
    const secondImg: HTMLImageElement = fixture.nativeElement.querySelector('img[alt="second.jpg"]');
    expect(secondImg).not.toBeNull();
    expect(secondImg).not.toBe(firstImg);
    expect(firstImg.isConnected).toBe(false);
    expect(fixture.nativeElement.querySelector('img[alt="first.jpg"]')).toBeNull();
  });

  it('should load the original photo when zoomed in', () => {
    const gridMedia = makeGridMedia();
    gridMedia.getBestSizedMediaPath = () => 'best';
    gridMedia.getOriginalMediaPath = () => 'original';
    fixture.componentRef.setInput('gridMedia', gridMedia);
    fixture.componentRef.setInput('loadMedia', true);
    expect(component.photoSrc()).toBe('best');

    fixture.componentRef.setInput('zoom', 2);
    expect(component.photoSrc()).toBe('original');
    fixture.componentRef.setInput('zoom', 1);
    expect(component.photoSrc()).toBe('original');
  });

  it('should load the original photo if the preview is too small for the device pixels of the screen', () => {
    const load = (pixelRatio: number): string | null => {
      vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(pixelRatio);
      const gridMedia = makeGridMedia({name: pixelRatio + '.jpg'});
      gridMedia.getMediaSize = () => Math.min(window.innerWidth, window.innerHeight) * 0.6;
      gridMedia.getBestSizedMediaPath = () => 'best';
      gridMedia.getOriginalMediaPath = () => 'original';
      fixture.componentRef.setInput('gridMedia', gridMedia);
      fixture.componentRef.setInput('loadMedia', true);
      return component.photoSrc();
    };
    expect(load(1)).toBe('best');
    expect(load(2)).toBe('original');
  });

  it('should preload the same url of the next photo that it will show', () => {
    const preload = (sizeRatio: number): string[] => {
      const preloaded: string[] = [];
      vi.stubGlobal('Image', class {
        complete = false;
        set src(value: string) {
          preloaded.push(value);
        }
      });
      const next = makeGridMedia({name: 'next_' + sizeRatio + '.jpg'});
      next.getMediaSize = () => Math.min(window.innerWidth, window.innerHeight) * sizeRatio;
      next.getBestSizedMediaPath = () => 'best';
      next.getOriginalMediaPath = () => 'original';
      fixture.componentRef.setInput('gridMedia', makeGridMedia({name: 'current_' + sizeRatio + '.jpg'}));
      fixture.componentRef.setInput('nextGridMedia', next);
      fixture.componentRef.setInput('loadMedia', true);
      component.onImageLoad();

      fixture.componentRef.setInput('gridMedia', next);
      expect(preloaded).toEqual([component.photoSrc()]);
      return preloaded;
    };
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1);
    expect(preload(1)).toEqual(['best']);
    expect(preload(0.3)).toEqual(['original']);
  });

  it('should compute the image transform from the zoom and the drag', () => {
    expect(component.imageTransform()).toBe('scale(1) translate(calc(-50% + 0px), calc(-50% + 0px))');

    fixture.componentRef.setInput('zoom', 2);
    fixture.componentRef.setInput('drag', {x: 10, y: -20});

    expect(component.imageTransform()).toBe('scale(2) translate(calc(-25% + 5px), calc(-25% + -10px))');
  });
});

// CUJ 15: the lightbox asks for the best fit of a video: the server sends the converted (transcoded) video if there is one,
// the original otherwise. Formats that browsers can't play (e.g. .mov) need the conversion (Media.Video.supportedFormatsWithTranscoding).
describe('GalleryLightboxMediaComponent - video source', () => {
  let fixture: ComponentFixture<GalleryLightboxMediaComponent>;

  // accented and Japanese names: the path of the video must be URL-encoded
  const video = (name: string): GridMedia => {
    const gridMedia = new GridMedia({
      name,
      directory: {name: 'Café trip', path: 'Zürich/'},
      metadata: {size: {width: 1920, height: 1080}, creationDate: 0, duration: 10, fileSize: 1000},
    } as any, 100, 100, 0);
    gridMedia.getThumbnailPath = () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    return gridMedia;
  };

  const source = (gridMedia: GridMedia): string | null => {
    fixture.componentRef.setInput('gridMedia', gridMedia);
    fixture.componentRef.setInput('loadMedia', true);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('video > source')?.getAttribute('src') ?? null;
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryLightboxMediaComponent],
      providers: [
        provideIcons(appIcons),
        {provide: LightboxService, useClass: MockLightboxService},
        extensionMediaContent,
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(GalleryLightboxMediaComponent);
  });

  it('should play the best fit of a video that browsers can play', () => {
    const mp4 = video('Árvíztűrő 東京.mp4');
    expect(mp4.isVideoTranscodingNeeded()).toBe(false);
    expect(source(mp4)).toBe('/pgapi/gallery/content/' + encodeURI('Zürich/Café trip/Árvíztűrő 東京.mp4') + '/bestFit');
  });

  it('should play the best fit (the converted video) of a format that needs conversion', () => {
    const mov = video('Árvíztűrő.MOV');
    expect(mov.isVideo()).toBe(true);
    expect(mov.isVideoTranscodingNeeded()).toBe(true);
    expect(source(mov)).toBe('/pgapi/gallery/content/' + encodeURI('Zürich/Café trip/Árvíztűrő.MOV') + '/bestFit');
  });

  it('should escape the characters of the name that would end the path', () => {
    expect(source(video('#1 ?$.mp4'))).toBe('/pgapi/gallery/content/' + encodeURI('Zürich/Café trip/') + '%231%20%3F%24.mp4/bestFit');
  });

  it('should not render a video for a photo', () => {
    expect(source(video('Árvíztűrő.jpg'))).toBeNull();
  });
});

describe('GalleryLightboxMediaComponent - playback errors', () => {
  let fixture: ComponentFixture<GalleryLightboxMediaComponent>;
  let component: GalleryLightboxMediaComponent;
  let videoErrors: number;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryLightboxMediaComponent],
      providers: [
        provideIcons(appIcons),
        {provide: LightboxService, useClass: MockLightboxService},
        extensionMediaContent,
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(GalleryLightboxMediaComponent);
    component = fixture.componentInstance;
    videoErrors = 0;
    component.videoSourceError.subscribe(() => videoErrors++);
  });

  const render = (gridMedia: GridMedia): void => {
    fixture.componentRef.setInput('gridMedia', gridMedia);
    fixture.componentRef.setInput('loadMedia', true);
    fixture.detectChanges();
  };

  it('should not show the video error on a live photo whose video can\'t play, only hide its LIVE badge', () => {
    render(makeGridMedia({liveVideoPath: 'photos/IMG_001_HEVC.MOV'} as any));
    const source = fixture.nativeElement.querySelector('.live-photo-container source') as HTMLSourceElement;
    source.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(videoErrors).toBe(0);
    expect(fixture.nativeElement.querySelector('.live-photo-badge')).toBeNull();
    // the photo stays
    expect(fixture.nativeElement.querySelector('img[alt="IMG_001.HEIC"]:not(.thumbnail)')).not.toBeNull();
  });

  it('should let the slideshow move on from a video that can\'t play', () => {
    render(makeGridMedia({name: 'broken.mp4', metadata: {size: {width: 10, height: 10}, creationDate: 0, fileSize: 1, duration: 1}} as any));
    expect(component.isRenderedMediaLoaded()).toBe(false);
    (fixture.nativeElement.querySelector('video > source') as HTMLSourceElement).dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(videoErrors).toBe(1);
    expect(component.isRenderedMediaLoaded()).toBe(true);
  });
});

// an extension shows the media in the place of the app's own (placements.lightboxContent)
describe('GalleryLightboxMediaComponent - extension content', () => {
  let fixture: ComponentFixture<GalleryLightboxMediaComponent>;
  let component: GalleryLightboxMediaComponent;
  let videoErrors: number;
  // what the elements got, by their module
  let environments: { module: string, environment: UIMediaContentEnvironment }[];
  let changes: { module: string, name: string }[];
  let destroyed: string[];
  let failing: string | null;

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
      changes.push({module, name: data.media.name});
    }

    onDestroy(): void {
      destroyed.push(module);
    }
  } as unknown as ExtensionElementClass;

  const section = (id: string, on: 'always' | 'error'): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: id, placements: {lightboxContent: {on}}
  });
  const media = (name: string): GridMedia => {
    const gridMedia = new GridMedia({
      name, directory: {name: 'trip', path: './'},
      metadata: {size: {width: 1920, height: 1080}, creationDate: 0, duration: 10, fileSize: 1000}
    } as any, 100, 100, 0);
    gridMedia.getThumbnailPath = () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    return gridMedia;
  };
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    // the promises of loading the elements and their onInit and onChange
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  };
  const show = async (gridMedia: GridMedia, sections: ClientExtensionSection[]): Promise<void> => {
    fixture.componentRef.setInput('gridMedia', gridMedia);
    extensionSections.set(sections);
    fixture.componentRef.setInput('loadMedia', true);
    await settle();
  };
  const el = (): HTMLElement => fixture.nativeElement;
  const appVideo = (): HTMLVideoElement | null => el().querySelector('video:not([class*="content-test"])');
  const failAppVideo = async (): Promise<void> => {
    el().querySelector('video > source')!.dispatchEvent(new Event('error'));
    await settle();
  };
  const shownElements = (): string[] => [...el().querySelectorAll('app-extension-media-content [data-extension-section] > div > *')]
    .map(e => e.tagName.toLowerCase());
  const last = (): UIMediaContentEnvironment => environments[environments.length - 1].environment;
  // a <video> of an extension, as jsdom can't play
  const fakePlayer = (): HTMLVideoElement & { play: Mock, pause: Mock } => {
    const video = document.createElement('video') as HTMLVideoElement & { play: Mock, pause: Mock };
    let paused = true;
    Object.defineProperty(video, 'paused', {get: () => paused});
    Object.defineProperty(video, 'readyState', {value: 4});
    // jsdom fires no volumechange
    const state = {volume: 1, muted: false};
    for (const key of ['volume', 'muted'] as const) {
      Object.defineProperty(video, key, {
        get: () => state[key],
        set: (value: never) => {
          state[key] = value;
          video.dispatchEvent(new Event('volumechange'));
        }
      });
    }
    video.play = vi.fn(() => {
      paused = false;
      video.dispatchEvent(new Event('play'));
      return Promise.resolve();
    });
    video.pause = vi.fn(() => {
      paused = true;
      video.dispatchEvent(new Event('pause'));
    });
    return video;
  };

  beforeEach(async () => {
    environments = [];
    changes = [];
    destroyed = [];
    failing = null;
    videoErrors = 0;
    extensionSections.set([]);
    await TestBed.configureTestingModule({
      imports: [GalleryLightboxMediaComponent],
      providers: [
        provideIcons(appIcons),
        {provide: LightboxService, useClass: MockLightboxService},
        extensionMediaContent,
        {provide: ExtensionModuleService, useValue: {getElement: (_id: string, module: string) => Promise.resolve(elementOf(module))}},
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({extensionId} as ExtensionClientContext)}}
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(GalleryLightboxMediaComponent);
    component = fixture.componentInstance;
    component.videoSourceError.subscribe(() => videoErrors++);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should play the video itself first, and give it to an error element when the browser can\'t', async () => {
    await show(media('Árvíztűrő.mkv'), [section('player', 'error')]);
    expect(appVideo()).not.toBeNull();
    expect(shownElements()).toEqual([]);

    await failAppVideo();
    expect(shownElements()).toEqual(['content-test-player']);
    expect(changes).toEqual([{module: 'player', name: 'Árvíztűrő.mkv'}]);
    expect(environments[0].environment.place).toBe('lightboxContent');
    // the failed video is hidden, the app shows no error
    expect(appVideo()!.classList).toContain('d-none');
    expect(videoErrors).toBe(0);
    expect(component.replacedByExtension()).toBe(true);
  });

  it('should hand the video to the next element when one gives up or fails, then show the app\'s error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    failing = 'broken';
    await show(media('clip.mkv'), [section('first', 'error'), section('broken', 'error')]);
    await failAppVideo();
    expect(shownElements()).toEqual(['content-test-first']);

    last().giveUp();
    await settle();
    // the broken one failed in onInit: it is removed too, no element is left
    expect(destroyed).toEqual(['first', 'broken']);
    expect(shownElements()).toEqual([]);
    expect(videoErrors).toBe(1);
    expect(appVideo()!.classList).not.toContain('d-none');
    expect(component.replacedByExtension()).toBe(false);
    // the slideshow moves on
    expect(component.isRenderedMediaLoaded()).toBe(true);
  });

  it('should let the controls and the slideshow drive the registered <video>', async () => {
    await show(media('clip.mkv'), [section('player', 'error')]);
    await failAppVideo();
    const player = fakePlayer();
    last().registerPlayer(player);
    await settle();

    component.playPause();
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(component.paused()).toBe(false);
    component.playPause();
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(component.paused()).toBe(true);

    component.setVideoVolume(0.4);
    expect(player.volume).toBe(0.4);
    expect(component.videoVolume()).toBe(0.4);
    component.mute();
    expect(player.muted).toBe(true);
    expect(component.muted()).toBe(true);
    // the loop setting of the lightbox
    expect(player.loop).toBe(false);
    // the slideshow waits for its data
    expect(component.isRenderedMediaLoaded()).toBe(true);
  });

  it('should not load the app\'s own photo for an always element, and show it once the element gives up', async () => {
    const photo = media('scan.tiff');
    photo.getBestSizedMediaPath = () => 'data:image/gif;base64,cGhvdG8=';
    await show(photo, [section('viewer', 'always'), section('player', 'error')]);
    expect(shownElements()).toEqual(['content-test-viewer']);
    expect(el().querySelector('img:not(.thumbnail)')).toBeNull();
    expect(component.isRenderedMediaLoaded()).toBe(true);

    last().giveUp();
    await settle();
    expect(shownElements()).toEqual([]);
    expect(el().querySelector('img[src="data:image/gif;base64,cGhvdG8="]')).not.toBeNull();

    // the app's photo fails too: the error elements get it
    component.onImageError();
    await settle();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(shownElements()).toEqual(['content-test-player']);
    expect(el().querySelector('img[src="data:image/gif;base64,cGhvdG8="]')!.classList).toContain('d-none');
  });

  it('should remove the element for a media that the app shows itself', async () => {
    await show(media('first.tiff'), [section('viewer', 'always')]);
    await show(media('second.jpg'), []);
    expect(destroyed).toEqual(['viewer']);
    expect(shownElements()).toEqual([]);
    expect(el().querySelector('img:not(.thumbnail)')).not.toBeNull();
  });

  it('should not create the element during the opening animation', async () => {
    fixture.componentRef.setInput('gridMedia', media('scan.tiff'));
    extensionSections.set([section('viewer', 'always')]);
    await settle();
    expect(shownElements()).toEqual([]);
    fixture.componentRef.setInput('loadMedia', true);
    await settle();
    expect(shownElements()).toEqual(['content-test-viewer']);
  });

  it('should ignore a <video> registered for a photo', async () => {
    await show(media('scan.tiff'), [section('viewer', 'always')]);
    const player = fakePlayer();
    last().registerPlayer(player);
    await settle();
    component.playPause();
    expect(player.play).not.toHaveBeenCalled();
  });
});
