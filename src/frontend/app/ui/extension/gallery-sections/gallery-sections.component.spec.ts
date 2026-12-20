import {ComponentFixture, TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {By} from '@angular/platform-browser';
import {GallerySectionsComponent} from './gallery-sections.component';
import {SlotComponent} from '../slot/slot.component';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionSection} from '../extension.service';
import {ExtensionModuleService} from '../extension-module.service';
import {ContentLoaderService} from '../../gallery/contentLoader.service';
import {ContentWrapperWithError} from '../../../../../common/entities/ContentWrapper';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {UIGallerySectionData, UIGallerySectionPlacement, UIGallerySectionPosition} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {SearchQueryTypes, TextSearch} from '../../../../../common/entities/SearchQueryDTO';

describe('GallerySectionsComponent', () => {
  let fixture: ComponentFixture<GallerySectionsComponent>;
  const content = signal<ContentWrapperWithError | null>(null);
  const user = signal<{ role: UserRoles } | null>({role: UserRoles.User});
  const gallerySections = signal<ClientExtensionSection[]>([]);
  const photo = {name: 'lake.jpg'} as MediaDTO;

  const section = (id: string, gallery: UIGallerySectionPlacement = {}, minRole?: UserRoles): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: 'client/section.mjs', placements: {gallery}, when: {minRole}
  });

  beforeEach(async () => {
    content.set(null);
    user.set({role: UserRoles.User});
    gallerySections.set([
      section('top'),
      section('middle', {position: 'belowFolders'}),
      section('photos', {position: 'abovePhotos'}),
      section('root-only', {views: ['root']}),
      section('folders-and-search', {position: 'abovePhotos', views: ['folder', 'search']}),
      section('admins', {}, UserRoles.Admin)
    ]);
    await TestBed.configureTestingModule({
      imports: [GallerySectionsComponent],
      providers: [
        {provide: ContentLoaderService, useValue: {content}},
        {provide: AuthenticationService, useValue: {user, isAuthenticated: () => true}},
        {provide: ExtensionService, useValue: {gallerySections}},
        // the elements never load: the slot's own spec shows them
        {provide: ExtensionModuleService, useValue: {getElement: () => new Promise(() => undefined)}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(GallerySectionsComponent);
  });

  const show = (position: UIGallerySectionPosition): void => {
    fixture.componentRef.setInput('position', position);
    fixture.detectChanges();
  };
  const openFolder = (path: string, name: string): void => {
    content.set({directory: {path, name, directories: [], media: [photo], metaFile: []}} as unknown as ContentWrapperWithError);
    fixture.detectChanges();
  };
  const slot = (): SlotComponent | null => fixture.debugElement.query(By.directive(SlotComponent))?.componentInstance ?? null;
  const ids = (): string[] => slot()!.sections().map(s => s.id);

  it('should show the sections of the start page at each position', () => {
    show('aboveFolders');
    openFolder('./', '.');
    expect(ids()).toEqual(['top', 'root-only']);
    expect(slot()!.data()).toEqual({view: 'root', directory: '', searchQuery: null, media: [photo], directories: [], metaFiles: []});
    expect(slot()!.place()).toBe('gallery');
    show('belowFolders');
    expect(ids()).toEqual(['middle']);
    show('abovePhotos');
    expect(ids()).toEqual(['photos']);
  });

  it('should give a folder as its path, also an accented one, and show its sections', () => {
    show('abovePhotos');
    openFolder('2024/', 'Árvíztűrő tükörfúrógép');
    expect(ids()).toEqual(['photos', 'folders-and-search']);
    expect(slot()!.data()).toEqual({view: 'folder', directory: '2024/Árvíztűrő tükörfúrógép', searchQuery: null, media: [photo], directories: [], metaFiles: []});
  });

  it('should give the sub-folders and the other files of the folder', () => {
    show('aboveFolders');
    const directories = [{name: 'lake', path: '2024/trip/'}];
    const metaFile = [{name: 'track.gpx'}];
    content.set({directory: {path: '2024/', name: 'trip', directories, media: [photo], metaFile}} as unknown as ContentWrapperWithError);
    fixture.detectChanges();
    expect((slot()!.data() as UIGallerySectionData).directories).toBe(directories);
    expect((slot()!.data() as UIGallerySectionData).metaFiles).toBe(metaFile);
  });

  it('should know the start page in either form', () => {
    show('aboveFolders');
    openFolder('.', '');
    expect((slot()!.data() as UIGallerySectionData).view).toBe('root');
    expect((slot()!.data() as UIGallerySectionData).directory).toBe('');
  });

  it('should give a search its query', () => {
    show('abovePhotos');
    const searchQuery = {type: SearchQueryTypes.keyword, value: 'lake'} as TextSearch;
    content.set({searchResult: {searchQuery, media: [photo], directories: [], metaFile: [], resultOverflow: false}} as unknown as ContentWrapperWithError);
    fixture.detectChanges();
    expect(ids()).toEqual(['photos', 'folders-and-search']);
    expect(slot()!.data()).toEqual({view: 'search', directory: null, searchQuery, media: [photo], directories: [], metaFiles: []});
  });

  it('should show the sections of a higher role only to it', () => {
    show('aboveFolders');
    openFolder('2024/', 'trip');
    expect(ids()).toEqual(['top']);
    user.set({role: UserRoles.Admin});
    fixture.detectChanges();
    expect(ids()).toEqual(['top', 'admins']);
  });

  it('should keep the data while the folder stays, and give a new one for another folder', () => {
    show('aboveFolders');
    openFolder('2024/', 'trip');
    const first = slot()!.data();
    user.set({role: UserRoles.Admin});
    fixture.detectChanges();
    expect(slot()!.data()).toBe(first);
    openFolder('2024/', 'lake');
    expect(slot()!.data()).not.toBe(first);
  });

  it('should show no slot while nothing is open', () => {
    show('aboveFolders');
    content.set({} as ContentWrapperWithError);
    fixture.detectChanges();
    expect(slot()).toBeNull();
  });
});
