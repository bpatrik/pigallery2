import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Router, provideRouter} from '@angular/router';
import {ActionModalComponent} from './action-modal.component';
import {ExtensionActionService} from '../extension-action.service';
import {NetworkService} from '../../../model/network/network.service';
import {NotificationService} from '../../../model/notification.service';
import {ContentLoaderService} from '../../gallery/contentLoader.service';
import {ClientExtensionAction, ClientExtensionGalleryAction} from '../extension.service';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {
  ExtensionClientContext,
  ExtensionElement,
  UIActionElementEnvironment,
  UIFormDTO,
  UIGalleryActionElementEnvironment,
  UIGallerySectionData
} from '../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionModuleService} from '../extension-module.service';
import {ExtensionContextService} from '../extension-context.service';
import {SearchQueryTypes, TextSearch} from '../../../../../common/entities/SearchQueryDTO';

type TagsEnvironment = UIActionElementEnvironment<{ tags: string[] }>;

/** The element popup of the tests: it keeps what it got, so the test can submit through it. */
class ModalTestPopup implements ExtensionElement<TagsEnvironment> {
  static last: { context: ExtensionClientContext, ui: TagsEnvironment } | null = null;
  readonly tag = 'modal-test-popup';
  readonly template = '<p>tags</p>';

  onInit(context: ExtensionClientContext, ui: TagsEnvironment): void {
    ModalTestPopup.last = {context, ui};
  }
}

describe('ActionModalComponent', () => {
  let fixture: ComponentFixture<ActionModalComponent>;
  let service: ExtensionActionService;
  let network: { postJson: ReturnType<typeof vi.fn> };
  let notification: { success: ReturnType<typeof vi.fn>, error: ReturnType<typeof vi.fn> };
  let contentLoader: { reloadCurrentContent: ReturnType<typeof vi.fn> };

  const media = {
    name: 'Árvíztűrő.jpg',
    directory: {name: 'trip', path: '2024/'},
    metadata: {caption: 'At the lake', rating: 4, keywords: ['lake'], size: {width: 10, height: 20}}
  } as unknown as MediaDTO;

  const action = (id: string, form: UIFormDTO, after: 'none' | 'reloadContent' = 'none'): ClientExtensionAction => ({
    extensionId: 'ext', id, label: 'Label of ' + id, svgIcon: {items: ''}, target: 'media', placements: {mediaTile: {}},
    action: {form, after}
  });
  const noteForm: UIFormDTO = {customFields: [{id: 'note', label: 'Note', type: 'string', keepValue: true}]};

  beforeEach(async () => {
    network = {postJson: vi.fn(() => Promise.resolve('ok'))};
    notification = {success: vi.fn(), error: vi.fn()};
    contentLoader = {reloadCurrentContent: vi.fn(() => Promise.resolve())};
    ModalTestPopup.last = null;
    await TestBed.configureTestingModule({
      imports: [ActionModalComponent],
      providers: [
        {provide: NetworkService, useValue: network},
        {provide: NotificationService, useValue: notification},
        {provide: ContentLoaderService, useValue: contentLoader},
        {
          provide: ExtensionModuleService,
          useValue: {getElement: () => Promise.resolve(ModalTestPopup)}
        },
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({apiVersion: 1, extensionId, locale: 'en'})}},
        provideRouter([{path: 'gallery', canActivate: [() => false], children: []}, {path: '**', children: []}]),
      ],
    }).compileComponents();
    service = TestBed.inject(ExtensionActionService);
    fixture = TestBed.createComponent(ActionModalComponent);
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement;
  const open = async (a: ClientExtensionAction, m = media): Promise<void> => {
    await service.click(a, m);
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const type = async (selector: string, value: string): Promise<void> => {
    const input = el().querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const submit = async (): Promise<void> => {
    el().querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('should show the form and post the media with the data', async () => {
    await open(action('edit', {header: 'Edit it', body: 'Change the caption', submitLabel: 'Save', fields: ['caption'], customFields: noteForm.customFields}));
    expect(el().querySelector('.modal-title')!.textContent).toBe('Edit it');
    expect(el().querySelector('.media-info')!.textContent).toContain('Árvíztűrő.jpg');
    expect(el().querySelector('button[type=submit]')!.textContent!.trim()).toBe('Save');
    expect(el().querySelector<HTMLInputElement>('#action-field-caption')!.value).toBe('At the lake');

    await type('#action-field-caption', 'At the sea');
    await type('#action-custom-note', 'hello');
    await submit();

    expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/edit', {
      items: ['2024/trip/Árvíztűrő.jpg'],
      data: {fields: {caption: 'At the sea'}, customFields: {note: 'hello'}}
    });
    expect(notification.success).toHaveBeenCalled();
    expect(el().querySelector('.modal')).toBeNull();
  });

  it('should close on Escape and keep the key from the page under it (e.g. the lightbox)', async () => {
    const closed = new KeyboardEvent('keydown', {key: 'Escape', cancelable: true});
    document.dispatchEvent(closed);
    // nothing open: the key is the page's
    expect(closed.defaultPrevented).toBe(false);

    await open(action('edit', noteForm));
    const escape = new KeyboardEvent('keydown', {key: 'Escape', cancelable: true});
    document.dispatchEvent(escape);
    fixture.detectChanges();

    expect(escape.defaultPrevented).toBe(true);
    expect(service.modal()).toBeNull();
    expect(el().querySelector('.modal')).toBeNull();
  });

  it('should edit objects and lists with their own inputs and post them with their types', async () => {
    const metadata = {
      fileSize: 1000,
      size: {width: 10, height: 20},
      positionData: {city: 'Zürich', GPSData: {latitude: 47.3, longitude: 8.5}},
      keywords: ['lake', 'summer'],
      faces: [{name: 'Alice', box: {left: 1, top: 2, width: 3, height: 4}}]
    };
    const m = {...media, metadata} as unknown as MediaDTO;
    await service.click(action('edit', {fields: ['fileSize', 'size', 'positionData', 'keywords', 'faces']}), m);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(el().querySelector<HTMLInputElement>('#action-field-size-width')!.value).toBe('10');
    expect(el().querySelector<HTMLInputElement>('#action-field-positionData-city')!.value).toBe('Zürich');
    expect(el().querySelector<HTMLInputElement>('#action-field-positionData-GPSData-latitude')!.value).toBe('47.3');
    expect(el().querySelector<HTMLInputElement>('#action-field-faces-0')!.value).toBe('Alice');

    await type('#action-field-fileSize', '2000');
    await type('#action-field-size-width', '30');
    await type('#action-field-positionData-city', '');
    await type('#action-field-positionData-GPSData-latitude', '47.5');
    await type('#action-field-positionData-GPSData-longitude', '');
    // a face can't lose its name
    await type('#action-field-faces-0', ' ');
    expect(el().querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    await type('#action-field-faces-0', 'Alice B.');
    // remove 'lake', add 'sea', and add one that stays empty
    el().querySelector<HTMLButtonElement>('#action-field-keywords-0 + button')!.click();
    // only keywords can be added or removed: faces belong to a region of the photo
    expect(el().querySelector('#action-field-faces-0 + button')).toBeNull();
    const addButtons = el().querySelectorAll<HTMLButtonElement>('fieldset > button');
    expect(addButtons.length).toBe(1);
    addButtons[0].click();
    addButtons[0].click();
    fixture.detectChanges();
    await fixture.whenStable();
    await type('#action-field-keywords-1', 'sea');
    await submit();

    expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/edit', {
      items: ['2024/trip/Árvíztűrő.jpg'],
      data: {
        fields: {
          fileSize: 2000,
          size: {width: 30, height: 20},
          positionData: {city: '', GPSData: {latitude: 47.5, longitude: null}},
          keywords: ['summer', 'sea'],
          faces: [{name: 'Alice B.', box: {left: 1, top: 2, width: 3, height: 4}}]
        }
      }
    });
    // the media of the grid did not change
    expect(metadata.size.width).toBe(10);
    expect(metadata.keywords).toEqual(['lake', 'summer']);
    expect(metadata.faces[0].name).toBe('Alice');
  });

  it('should edit the creation date with a date picker in the time zone of the photo', async () => {
    // 10:30:15 UTC, taken at 12:30:15 local time
    const dated = {...media, metadata: {...media.metadata, creationDate: Date.UTC(2024, 5, 1, 10, 30, 15), creationDateOffset: '+02:00'}} as MediaDTO;
    await open(action('date', {fields: ['creationDate', 'creationDateOffset']}), dated);
    const date = el().querySelector<HTMLInputElement>('#action-field-creationDate')!;
    expect(date.type).toBe('datetime-local');
    expect(date.value).toBe('2024-06-01T12:30:15');

    await type('#action-field-creationDate', '2024-06-02T08:00:05');
    // a corrected time zone keeps the time the photo shows
    await type('#action-field-creationDateOffset', '-05:00');
    expect(el().querySelector<HTMLInputElement>('#action-field-creationDate')!.value).toBe('2024-06-02T08:00:05');
    await submit();

    expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/date', {
      items: ['2024/trip/Árvíztűrő.jpg'],
      data: {fields: {creationDate: Date.UTC(2024, 5, 2, 13, 0, 5), creationDateOffset: '-05:00'}}
    });
  });

  it('should show the creation date in UTC when the photo has no time zone', async () => {
    const dated = {...media, metadata: {...media.metadata, creationDate: Date.UTC(2024, 5, 1, 10, 30, 15)}} as MediaDTO;
    await open(action('date', {fields: ['creationDate']}), dated);
    expect(el().querySelector<HTMLInputElement>('#action-field-creationDate')!.value).toBe('2024-06-01T10:30:15');

    await type('#action-field-creationDate', '2024-06-02T08:00:05');
    await submit();

    expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/date', {
      items: ['2024/trip/Árvíztűrő.jpg'],
      data: {fields: {creationDate: Date.UTC(2024, 5, 2, 8, 0, 5)}}
    });
  });

  it('should fall back to the label as header and need the required fields', async () => {
    await open(action('confirm', {customFields: [{id: 'sure', label: 'I am sure', type: 'boolean', required: true}]}));
    expect(el().querySelector('.modal-title')!.textContent).toBe('Label of confirm');
    const submitButton = el().querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(submitButton.disabled).toBe(true);
    el().querySelector<HTMLInputElement>('#action-custom-sure')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(submitButton.disabled).toBe(false);
  });

  it('should keep the popup open with the message on an error, and not reload', async () => {
    network.postJson.mockRejectedValueOnce({message: 'Not rated yet'});
    await open(action('fails', noteForm, 'reloadContent'));
    await type('#action-custom-note', 'typed');
    await submit();

    expect(el().querySelector('.modal')).not.toBeNull();
    expect(el().querySelector('.alert-danger')!.textContent).toContain('Not rated yet');
    expect(el().querySelector<HTMLInputElement>('#action-custom-note')!.value).toBe('typed');
    expect(contentLoader.reloadCurrentContent).not.toHaveBeenCalled();
    expect(notification.success).not.toHaveBeenCalled();
  });

  it('should reload the content after the action if asked', async () => {
    await open(action('reloads', {}, 'reloadContent'));
    await submit();
    expect(contentLoader.reloadCurrentContent).toHaveBeenCalledTimes(1);

    await open(action('stays', {}));
    await submit();
    expect(contentLoader.reloadCurrentContent).toHaveBeenCalledTimes(1);
  });

  it('should keep the value of a keepValue field per action', async () => {
    await open(action('first', noteForm));
    await type('#action-custom-note', 'favorite');
    await submit();

    await open(action('first', noteForm));
    expect(el().querySelector<HTMLInputElement>('#action-custom-note')!.value).toBe('favorite');
    service.close();

    // the same field id of another action starts empty
    await open(action('second', noteForm));
    expect(el().querySelector<HTMLInputElement>('#action-custom-note')!.value).toBe('');
  });

  it('should run an action without a form straight away, and toast its error', async () => {
    const a: ClientExtensionAction = {...action('direct', {}), action: {after: 'none'}};
    await service.click(a, media);
    expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/direct', {items: ['2024/trip/Árvíztűrő.jpg'], data: {}});
    expect(service.modal()).toBeNull();

    network.postJson.mockRejectedValueOnce({message: 'Nope'});
    await service.click(a, media);
    expect(notification.error).toHaveBeenCalledWith(expect.stringContaining('Nope'));
  });

  describe('element popup', () => {
    const elementAction: ClientExtensionAction = {
      extensionId: 'ext', id: 'tags', label: 'Edit tags', svgIcon: {items: ''}, target: 'media', placements: {mediaTile: {}},
      action: {element: 'client/tags.js', after: 'none'}
    };
    const popup = (): { context: ExtensionClientContext, ui: TagsEnvironment } => ModalTestPopup.last!;
    const openPopup = async (): Promise<void> => {
      await open(elementAction);
      // the element is created after its module loaded
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('should show the element with the media, and post what it submits', async () => {
      await openPopup();

      expect(el().querySelector('.modal-title')!.textContent).toBe('Edit tags');
      expect(el().querySelector('form')).toBeNull();
      expect(el().querySelector('modal-test-popup')!.shadowRoot!.textContent).toBe('tags');
      expect(popup().ui.items).toEqual([media]);
      // and the shared context of the extension
      expect(popup().context.extensionId).toBe('ext');
      expect(popup().context.apiVersion).toBe(1);

      await popup().ui.submit({tags: ['lake', 'sea']});
      fixture.detectChanges();

      expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/tags', {
        items: ['2024/trip/Árvíztűrő.jpg'],
        data: {tags: ['lake', 'sea']}
      });
      expect(notification.success).toHaveBeenCalled();
      expect(el().querySelector('.modal')).toBeNull();
    });

    it('should keep the popup open on an error, show it and reject with it', async () => {
      network.postJson.mockRejectedValueOnce(new Error('No tags given'));
      await openPopup();

      await expect(popup().ui.submit({tags: []})).rejects.toThrow('No tags given');
      fixture.detectChanges();

      expect(el().querySelector('.alert-danger')!.textContent).toContain('No tags given');
      expect(el().querySelector('modal-test-popup')).not.toBeNull();

      // the next submit works
      await popup().ui.submit({tags: ['lake']});
      fixture.detectChanges();
      expect(el().querySelector('.modal')).toBeNull();
    });

    it('should close when another page opens, not when the navigation was cancelled', async () => {
      const router = TestBed.inject(Router);
      await openPopup();

      await expect(router.navigateByUrl('/gallery')).resolves.toBe(false);
      fixture.detectChanges();
      expect(el().querySelector('.modal')).not.toBeNull();

      await expect(router.navigateByUrl('/search/lake')).resolves.toBe(true);
      fixture.detectChanges();
      expect(el().querySelector('.modal')).toBeNull();
    });

    it('should close without running the action', async () => {
      await openPopup();

      popup().ui.close();
      fixture.detectChanges();

      expect(el().querySelector('.modal')).toBeNull();
      expect(network.postJson).not.toHaveBeenCalled();
    });
  });

  it('should do nothing for an indicator', async () => {
    await service.click({...action('indicator', {}), action: undefined}, media);
    expect(network.postJson).not.toHaveBeenCalled();
    expect(service.modal()).toBeNull();
  });

  describe('gallery action', () => {
    const galleryAction = (id: string, run: ClientExtensionGalleryAction['action']): ClientExtensionGalleryAction => ({
      extensionId: 'ext', id, key: 'ext/' + id, label: 'Label of ' + id, svgIcon: {items: ''}, target: 'gallery',
      placements: {galleryNavbar: {}}, action: run
    });
    const folder = (directory: string): UIGallerySectionData => ({
      view: directory === '' ? 'root' : 'folder', directory, searchQuery: null, media: [media], directories: [], metaFiles: []
    });
    const searchQuery = {type: SearchQueryTypes.keyword, value: 'lake'} as TextSearch;
    const search: UIGallerySectionData = {view: 'search', directory: null, searchQuery, media: [media], directories: [], metaFiles: []};
    const openGallery = async (a: ClientExtensionGalleryAction, content: UIGallerySectionData): Promise<void> => {
      await service.clickGallery(a, content);
      fixture.detectChanges();
      await fixture.whenStable();
    };

    it('should show the form with the folder, post the folder with the data and reload', async () => {
      await openGallery(galleryAction('reindex', {form: noteForm, after: 'reloadContent'}), folder('2024/Árvíztűrő tükörfúrógép'));
      expect(el().querySelector('.modal-title')!.textContent).toBe('Label of reindex');
      expect(el().querySelector('.media-info')!.textContent).toContain('Folder: Árvíztűrő tükörfúrógép');
      await type('#action-custom-note', 'again');
      await submit();
      expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/reindex',
        {directory: '2024/Árvíztűrő tükörfúrógép', data: {customFields: {note: 'again'}}});
      expect(contentLoader.reloadCurrentContent).toHaveBeenCalled();
      expect(el().querySelector('.modal')).toBeNull();
    });

    it('should call the start page Home, and post it as an empty path', async () => {
      await openGallery(galleryAction('reindex', {form: {}}), folder(''));
      expect(el().querySelector('.media-info')!.textContent).toContain('Folder: Home');
      await submit();
      expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/reindex', {directory: '', data: {}});
    });

    it('should run on a search straight away without a form, with its query', async () => {
      await service.clickGallery(galleryAction('count', {after: 'none'}), search);
      expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/count', {searchQuery, data: {}});
      expect(service.modal()).toBeNull();
    });

    it('should not name a search in the form', async () => {
      await openGallery(galleryAction('count', {form: noteForm}), search);
      expect(el().querySelector('.media-info')).toBeNull();
    });

    it('should give the element the page, and post what it submits with the folder', async () => {
      const content = folder('2024/trip');
      await openGallery(galleryAction('tags', {element: 'client/tags.js'}), content);
      // the element is created after its module loaded
      await fixture.whenStable();
      fixture.detectChanges();
      const ui = ModalTestPopup.last!.ui as unknown as UIGalleryActionElementEnvironment<{ tags: string[] }>;
      expect(ui.content).toBe(content);
      expect('items' in ui).toBe(false);

      await ui.submit({tags: ['lake']});
      expect(network.postJson).toHaveBeenCalledWith('/extension/ext/ui/action/tags', {directory: '2024/trip', data: {tags: ['lake']}});
    });
  });
});
