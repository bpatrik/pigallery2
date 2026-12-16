import {signal} from '@angular/core';
import {ExtensionMediaContent} from './extension-media-content';
import type {ClientExtensionSection} from '../extension.service';
import {UIMediaContentTrigger} from '../../../../../common/entities/extension/IClientUIConfig';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';

describe('ExtensionMediaContent', () => {
  const section = (id: string, on: UIMediaContentTrigger): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: id, placements: {lightboxContent: {on}}
  });
  let sections: ReturnType<typeof signal<ClientExtensionSection[]>>;
  let media: ReturnType<typeof signal<MediaDTO>>;
  let content: ExtensionMediaContent;
  const mediaDTO = (name: string): MediaDTO => ({name} as MediaDTO);

  beforeEach(() => {
    sections = signal<ClientExtensionSection[]>([]);
    media = signal(mediaDTO('first.mkv'));
    content = new ExtensionMediaContent('lightboxContent', sections, media);
  });

  it('should leave the media to the app without sections', () => {
    expect(content.section()).toBeNull();
    expect(content.replacesApp()).toBe(false);
    expect(content.appError()).toBe(false);
    content.markAppFailed();
    expect(content.section()).toBeNull();
    expect(content.appError()).toBe(true);
  });

  it('should give the media to the always elements in their order, then to the app', () => {
    const first = section('first', 'always');
    const second = section('second', 'always');
    sections.set([section('on-error', 'error'), first, second]);
    expect(content.section()).toBe(first);
    expect(content.replacesApp()).toBe(true);

    content.giveUp(first);
    expect(content.section()).toBe(second);
    content.giveUp(second);
    expect(content.section()).toBeNull();
    expect(content.replacesApp()).toBe(false);
  });

  it('should give the media to the error elements only once the app failed, then show the app\'s error', () => {
    const always = section('always', 'always');
    const first = section('first', 'error');
    const second = section('second', 'error');
    sections.set([first, always, second]);
    content.giveUp(always);
    expect(content.section()).toBeNull();

    content.markAppFailed();
    expect(content.section()).toBe(first);
    expect(content.appError()).toBe(false);
    // the app's own media failed: an error element doesn't keep it from loading, it is already there
    expect(content.replacesApp()).toBe(false);
    content.giveUp(first);
    expect(content.section()).toBe(second);
    content.giveUp(second);
    expect(content.section()).toBeNull();
    expect(content.appError()).toBe(true);
  });

  it('should ignore a section that doesn\'t show the media (a late call of a removed element)', () => {
    const first = section('first', 'always');
    const second = section('second', 'always');
    sections.set([first, second]);
    content.giveUp(second);
    expect(content.section()).toBe(first);
    content.giveUp(first);
    content.giveUp(first);
    expect(content.section()).toBe(second);
  });

  it('should start over with the next media: its sections, and the app\'s own not failed yet', () => {
    const first = section('first', 'always');
    sections.set([first, section('on-error', 'error')]);
    content.giveUp(first);
    content.markAppFailed();
    expect(content.section()?.id).toBe('on-error');

    media.set(mediaDTO('second.mkv'));
    sections.set([first, section('on-error', 'error')]);
    expect(content.appFailed()).toBe(false);
    expect(content.section()).toBe(first);
  });

  it('should take the failure of the place\'s own media also from a signal (a thumbnail)', () => {
    const thumbnailFailed = signal(false);
    content = new ExtensionMediaContent('mediaTileContent', sections, media, thumbnailFailed);
    const onError: ClientExtensionSection = {...section('label', 'error'), placements: {mediaTileContent: {on: 'error'}}};
    sections.set([onError]);
    expect(content.section()).toBeNull();
    thumbnailFailed.set(true);
    expect(content.section()).toBe(onError);
  });

  it('should keep the registered <video> only for its element: not for the next section or media', () => {
    const first = section('first', 'always');
    sections.set([first, section('second', 'always')]);
    expect(content.player()).toBeNull();
    expect(content.isLoaded()).toBe(true);
    const video = document.createElement('video');
    content.setPlayer(video);
    expect(content.player()).toBe(video);
    // jsdom has no data
    expect(content.isLoaded()).toBe(false);

    content.giveUp(first);
    expect(content.player()).toBeNull();
    content.setPlayer(video);
    media.set(mediaDTO('second.mkv'));
    expect(content.player()).toBeNull();
  });

  it('should only take the sections of its place', () => {
    const tile: ClientExtensionSection = {...section('tile', 'always'), placements: {mediaTileContent: {on: 'always'}}};
    sections.set([tile]);
    expect(content.section()).toBeNull();
  });
});
