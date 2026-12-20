import {ComponentFixture, TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {GalleryNavbarComponent} from './gallery-navbar.component';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionGalleryAction} from '../extension.service';
import {ExtensionActionService} from '../extension-action.service';
import {ContentLoaderService} from '../../gallery/contentLoader.service';
import {ContentWrapperWithError} from '../../../../../common/entities/ContentWrapper';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {UIGalleryNavbarPlacement, UIGallerySectionData} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {SearchQueryTypes, TextSearch} from '../../../../../common/entities/SearchQueryDTO';

describe('GalleryNavbarComponent', () => {
  let fixture: ComponentFixture<GalleryNavbarComponent>;
  const content = signal<ContentWrapperWithError | null>(null);
  const user = signal<{ role: UserRoles } | null>({role: UserRoles.User});
  const galleryNavbarActions = signal<ClientExtensionGalleryAction[]>([]);
  let clickGallery: ReturnType<typeof vi.fn>;
  const photo = {name: 'lake.jpg'} as MediaDTO;

  const action = (id: string, galleryNavbar: UIGalleryNavbarPlacement = {}, extra: Partial<ClientExtensionGalleryAction> = {}): ClientExtensionGalleryAction => ({
    extensionId: 'ext', id, key: 'ext/' + id, label: 'Label of ' + id, svgIcon: {items: '<path d="M0 0h1v1z"/>'}, target: 'gallery',
    placements: {galleryNavbar}, when: {minRole: UserRoles.User}, action: {after: 'none'}, ...extra
  });

  beforeEach(async () => {
    content.set(null);
    user.set({role: UserRoles.User});
    clickGallery = vi.fn(() => Promise.resolve());
    galleryNavbarActions.set([
      action('everywhere'),
      action('folders', {views: ['root', 'folder']}),
      action('search-only', {views: ['search']}),
      action('admins', {}, {when: {minRole: UserRoles.Admin}}),
      action('indicator', {}, {action: undefined})
    ]);
    await TestBed.configureTestingModule({
      imports: [GalleryNavbarComponent],
      providers: [
        {provide: ContentLoaderService, useValue: {content}},
        {provide: AuthenticationService, useValue: {user}},
        {provide: ExtensionService, useValue: {galleryNavbarActions}},
        {provide: ExtensionActionService, useValue: {clickGallery}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(GalleryNavbarComponent);
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement;
  const labels = (): string[] => [...el().querySelectorAll('.extension-action')].map(b => b.getAttribute('aria-label')!);
  const openFolder = (path: string, name: string): void => {
    content.set({directory: {path, name, directories: [], media: [photo], metaFile: []}} as unknown as ContentWrapperWithError);
    fixture.detectChanges();
  };

  it('should show nothing while no folder or search is open', () => {
    expect(labels()).toEqual([]);
    content.set({} as ContentWrapperWithError);
    fixture.detectChanges();
    expect(labels()).toEqual([]);
  });

  it('should show the buttons of the open page, each with its icon and a divider', () => {
    openFolder('2024/', 'trip');
    expect(labels()).toEqual(['Label of everywhere', 'Label of folders', 'Label of indicator']);
    expect(el().querySelectorAll('.divider').length).toBe(3);
    expect(el().querySelector('button[title="Label of everywhere"] app-extension-action-icon path')).not.toBeNull();

    content.set({searchResult: {searchQuery: {type: SearchQueryTypes.keyword, value: 'lake'} as TextSearch, media: [photo], directories: [], metaFile: []}} as unknown as ContentWrapperWithError);
    fixture.detectChanges();
    expect(labels()).toEqual(['Label of everywhere', 'Label of search-only', 'Label of indicator']);
  });

  it('should show the buttons of a higher role only to it', () => {
    openFolder('.', '');
    user.set({role: UserRoles.Admin});
    fixture.detectChanges();
    expect(labels()).toContain('Label of admins');
  });

  it('should run the action on the open folder, and show an indicator as not clickable', () => {
    openFolder('2024/', 'Árvíztűrő tükörfúrógép');
    el().querySelector<HTMLButtonElement>('button[title="Label of folders"]')!.click();
    expect(clickGallery).toHaveBeenCalledWith(galleryNavbarActions()[1], {
      view: 'folder', directory: '2024/Árvíztűrő tükörfúrógép', searchQuery: null, media: [photo], directories: [], metaFiles: []
    } as UIGallerySectionData);
    expect(el().querySelector('[title="Label of indicator"]')!.tagName).toBe('SPAN');
  });
});
