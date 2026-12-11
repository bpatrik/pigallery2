import {ComponentFixture, TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {MediaSectionsComponent} from './media-sections.component';
import type {ClientExtensionSection} from '../extension.service';
import {ExtensionModuleService} from '../extension-module.service';
import {SlotComponent} from '../slot/slot.component';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {UIMediaSectionData} from '../../../../../common/entities/extension/IClientUIConfig';

describe('MediaSectionsComponent', () => {
  let fixture: ComponentFixture<MediaSectionsComponent>;

  const section = (id: string, extra: Partial<ClientExtensionSection> = {}): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: 'client/' + id + '.mjs', placements: {lightbox: {}}, ...extra
  });
  const photo = (name: string): MediaDTO =>
    ({name, directory: {name: 'trip', path: './'}, metadata: {size: {width: 1, height: 1}, creationDate: 0, fileSize: 1}} as MediaDTO);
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
    fixture.componentRef.setInput('place', 'lightbox');
    fixture.detectChanges();
  });

  it('should give the sections the media and its thumbnail, a new one only for a new media', () => {
    expect(slot().sections().map(s => s.id)).toEqual(['palette']);
    expect(slot().place()).toBe('lightbox');
    const first = slot().data() as UIMediaSectionData;
    expect(first.media.name).toBe('lake.jpg');
    // the smallest thumbnail of the media
    expect(first.thumbnailUrl).toMatch(/\/gallery\/content\/trip\/lake\.jpg\/\d+$/);
    fixture.componentRef.setInput('sections', [section('palette'), section('other')]);
    fixture.detectChanges();
    expect(slot().data()).toBe(first);
    fixture.componentRef.setInput('media', photo('river.jpg'));
    fixture.detectChanges();
    expect((slot().data() as UIMediaSectionData).media.name).toBe('river.jpg');
  });
});
