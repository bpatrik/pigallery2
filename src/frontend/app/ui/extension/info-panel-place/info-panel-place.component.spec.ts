import {ComponentFixture, TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {InfoPanelPlaceComponent} from './info-panel-place.component';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionAction, ClientExtensionSection} from '../extension.service';
import {ExtensionModuleService} from '../extension-module.service';
import {SlotComponent} from '../slot/slot.component';
import {By} from '@angular/platform-browser';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {UIInfoPanelRow} from '../../../../../common/entities/extension/IClientUIConfig';

describe('InfoPanelPlaceComponent', () => {
  let fixture: ComponentFixture<InfoPanelPlaceComponent>;
  const infoPanelActions = signal<ClientExtensionAction[]>([]);
  const infoPanelSections = signal<ClientExtensionSection[]>([]);
  const user = signal<{ role: UserRoles } | null>({role: UserRoles.Admin});

  const action = (id: string, extra: Partial<ClientExtensionAction> = {}): ClientExtensionAction => ({
    extensionId: 'ext', id, label: 'Label of ' + id, svgIcon: {items: '<path d="M0 0"/>'},
    target: 'media', placements: {infoPanel: {}}, action: {after: 'none'}, ...extra
  });
  const photo = (name: string, rating?: number): MediaDTO =>
    ({name, directory: {name: 'trip', path: './'}, metadata: {size: {width: 1, height: 1}, creationDate: 0, fileSize: 1, rating}} as MediaDTO);
  const rows = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('.extension-actions .extension-action'));
  const setMedia = (media: MediaDTO): void => {
    fixture.componentRef.setInput('media', media);
    fixture.detectChanges();
  };
  // the labels this place shows for the rows the panel shows
  const labelsAt = (after: UIInfoPanelRow | null, shown: UIInfoPanelRow[]): string[] => {
    fixture.componentRef.setInput('after', after);
    fixture.componentRef.setInput('rows', shown);
    fixture.detectChanges();
    return rows().map(r => r.textContent!.replace('Label of ', '').trim());
  };

  beforeEach(async () => {
    user.set({role: UserRoles.Admin});
    infoPanelSections.set([]);
    infoPanelActions.set([
      action('everywhere'),
      action('rated', {when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}),
      action('for-admins', {when: {minRole: UserRoles.Admin}}),
      action('indicator', {action: undefined})
    ]);
    await TestBed.configureTestingModule({
      imports: [InfoPanelPlaceComponent],
      providers: [
        {provide: ExtensionService, useValue: {infoPanelActions, infoPanelSections}},
        // the elements of the sections never load: the slot's own spec shows them
        {provide: ExtensionModuleService, useValue: {getElement: () => new Promise(() => undefined)}},
        {provide: AuthenticationService, useValue: {user, isAuthenticated: () => true}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(InfoPanelPlaceComponent);
    fixture.componentRef.setInput('rows', ['file', 'date', 'map']);
    setMedia(photo('lake.jpg'));
  });

  it('should show the matching ones as buttons with their labels', () => {
    expect(rows().map(r => [r.tagName, r.textContent!.trim()])).toEqual([
      ['BUTTON', 'Label of everywhere'],
      ['BUTTON', 'Label of for-admins'],
      // an indicator is not clickable
      ['SPAN', 'Label of indicator']
    ]);
  });

  it('should check `when` again for another media and role', () => {
    setMedia(photo('rated.jpg', 5));
    expect(rows().map(r => r.textContent!.trim())).toContain('Label of rated');

    user.set({role: UserRoles.User});
    fixture.detectChanges();
    expect(rows().map(r => r.textContent!.trim())).not.toContain('Label of for-admins');
  });

  it('should send the clicked action', () => {
    const clicked = vi.fn();
    fixture.componentInstance.action.subscribe(clicked);
    rows()[0].click();
    expect(clicked).toHaveBeenCalledWith(infoPanelActions()[0]);
  });

  describe('after a row', () => {
    beforeEach(() => {
      infoPanelActions.set([
        action('top'),
        action('after-date', {placements: {infoPanel: {after: 'date'}}}),
        action('after-camera', {placements: {infoPanel: {after: 'camera'}}}),
        action('after-title', {placements: {infoPanel: {after: 'title'}}})
      ]);
    });

    it('should show each action only in its place', () => {
      const shown: UIInfoPanelRow[] = ['title', 'file', 'date', 'camera', 'map'];
      expect(labelsAt(null, shown)).toEqual(['top']);
      expect(labelsAt('title', shown)).toEqual(['after-title']);
      expect(labelsAt('date', shown)).toEqual(['after-date']);
      expect(labelsAt('camera', shown)).toEqual(['after-camera']);
      expect(labelsAt('file', shown)).toEqual([]);
    });

    // e.g. a photo without camera data, or without a title: the button doesn't disappear
    it('should show an action whose row the media lacks after the closest row above it, or at the top', () => {
      const shown: UIInfoPanelRow[] = ['file', 'date', 'map'];
      expect(labelsAt('date', shown)).toEqual(['after-date', 'after-camera']);
      expect(labelsAt(null, shown)).toEqual(['top', 'after-title']);
    });
  });

  describe('sections', () => {
    const section = (id: string, extra: Partial<ClientExtensionSection> = {}): ClientExtensionSection => ({
      extensionId: 'ext', id, key: 'ext/' + id, element: 'client/' + id + '.mjs', placements: {infoPanel: {}}, ...extra
    });
    const slot = (): SlotComponent | null => fixture.debugElement.query(By.directive(SlotComponent))?.componentInstance ?? null;
    const sectionsAt = (after: UIInfoPanelRow | null, shown: UIInfoPanelRow[] = ['file', 'date', 'camera', 'map']): string[] => {
      fixture.componentRef.setInput('after', after);
      fixture.componentRef.setInput('rows', shown);
      fixture.detectChanges();
      return slot()?.sections().map(s => s.id) ?? [];
    };

    beforeEach(() => {
      infoPanelActions.set([]);
      infoPanelSections.set([
        section('top'),
        section('lens', {placements: {infoPanel: {after: 'camera'}}}),
        section('rated', {when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}),
        section('videos', {when: {media: 'video'}}),
        section('for-admins', {when: {minRole: UserRoles.Admin}})
      ]);
    });

    it('should show the sections of this place whose `when` matches the media and the role', () => {
      expect(sectionsAt(null)).toEqual(['top', 'for-admins']);
      expect(sectionsAt('camera')).toEqual(['lens']);
      expect(sectionsAt('date')).toEqual([]);
      setMedia(photo('rated.jpg', 5));
      user.set({role: UserRoles.User});
      expect(sectionsAt(null)).toEqual(['top', 'rated']);
    });

    it('should show a section whose row the media lacks after the closest row above it', () => {
      expect(sectionsAt('date', ['file', 'date', 'map'])).toEqual(['lens']);
    });

    it('should show its sections below its buttons', () => {
      infoPanelActions.set([action('tag')]);
      sectionsAt(null);
      const children = [...(fixture.nativeElement as HTMLElement).children].map(e => e.className.split(' ')[0]);
      expect(children).toEqual(['extension-actions', 'extension-sections']);
    });

    it('should give the sections the media and its thumbnail, a new one only for a new media', () => {
      sectionsAt(null);
      const first = slot()!.environment() as { media: MediaDTO, thumbnailUrl: string };
      expect(first.media.name).toBe('lake.jpg');
      // the smallest thumbnail of the media
      expect(first.thumbnailUrl).toMatch(/\/gallery\/content\/trip\/lake\.jpg\/\d+$/);
      user.set({role: UserRoles.User});
      fixture.detectChanges();
      expect(slot()!.environment()).toBe(first);
      setMedia(photo('river.jpg'));
      expect((slot()!.environment() as { media: MediaDTO }).media.name).toBe('river.jpg');
    });

    it('should show no slot without sections', () => {
      infoPanelSections.set([]);
      expect(sectionsAt(null)).toEqual([]);
      expect(slot()).toBeNull();
    });
  });

  it('should show nothing without actions', () => {
    infoPanelActions.set([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.extension-actions')).toBeNull();
  });
});
