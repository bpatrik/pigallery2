import {ComponentFixture, TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {MediaSectionsComponent} from './media-sections.component';
import type {ClientExtensionSection} from '../extension.service';
import {ExtensionModuleService} from '../extension-module.service';
import {SlotComponent} from '../slot/slot.component';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {UserRoles} from '../../../../../common/entities/UserDTO';

describe('MediaSectionsComponent', () => {
  let fixture: ComponentFixture<MediaSectionsComponent>;

  const section = (id: string, extra: Partial<ClientExtensionSection> = {}): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: 'client/' + id + '.mjs', placements: {lightbox: {}}, ...extra
  });
  const photo = (name: string, rating?: number): MediaDTO =>
    ({name, directory: {name: 'trip', path: './'}, metadata: {size: {width: 1, height: 1}, creationDate: 0, fileSize: 1, rating}} as MediaDTO);
  const slot = (): SlotComponent => fixture.debugElement.query(By.directive(SlotComponent)).componentInstance;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MediaSectionsComponent],
      providers: [
        // the elements never load: the slot's own spec shows them
        {provide: ExtensionModuleService, useValue: {getElement: () => new Promise(() => undefined)}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(MediaSectionsComponent);
    fixture.componentRef.setInput('sections', [section('palette')]);
    fixture.componentRef.setInput('media', photo('lake.jpg'));
    fixture.detectChanges();
  });

  it('should give the sections the media and its thumbnail, a new one only for a new media', () => {
    expect(slot().sections().map(s => s.id)).toEqual(['palette']);
    const first = slot().environment() as { media: MediaDTO, thumbnailUrl: string };
    expect(first.media.name).toBe('lake.jpg');
    // the smallest thumbnail of the media
    expect(first.thumbnailUrl).toMatch(/\/gallery\/content\/trip\/lake\.jpg\/\d+$/);
    fixture.componentRef.setInput('sections', [section('palette'), section('other')]);
    fixture.detectChanges();
    expect(slot().environment()).toBe(first);
    fixture.componentRef.setInput('media', photo('river.jpg'));
    fixture.detectChanges();
    expect((slot().environment() as { media: MediaDTO }).media.name).toBe('river.jpg');
  });

  it('should keep the sections whose `when` matches the media and the role', () => {
    const sections = [
      section('all'),
      section('rated', {when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}),
      section('videos', {when: {media: 'video'}}),
      section('for-admins', {when: {minRole: UserRoles.Admin}})
    ];
    const ids = (media: MediaDTO | undefined, role: UserRoles): string[] => MediaSectionsComponent.matching(sections, media, role).map(s => s.id);
    expect(ids(photo('lake.jpg'), UserRoles.Admin)).toEqual(['all', 'for-admins']);
    expect(ids(photo('rated.jpg', 5), UserRoles.User)).toEqual(['all', 'rated']);
    expect(ids(undefined, UserRoles.Admin)).toEqual([]);
  });
});
