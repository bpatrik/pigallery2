import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ActionModalComponent} from './action-modal.component';
import {ExtensionActionService} from '../../../model/extension-action.service';
import {NetworkService} from '../../../model/network/network.service';
import {NotificationService} from '../../../model/notification.service';
import {ContentLoaderService} from '../../gallery/contentLoader.service';
import {ClientExtensionAction} from '../../../model/extension.service';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {UIFormDTO} from '../../../../../common/entities/extension/IClientUIConfig';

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
    extensionId: 'ext', id, label: 'Label of ' + id, svgIcon: {items: ''}, target: 'media', placements: ['mediaTile'],
    action: {form, after}
  });
  const noteForm: UIFormDTO = {customFields: [{id: 'note', label: 'Note', type: 'string', keepValue: true}]};

  beforeEach(async () => {
    network = {postJson: vi.fn(() => Promise.resolve('ok'))};
    notification = {success: vi.fn(), error: vi.fn()};
    contentLoader = {reloadCurrentContent: vi.fn(() => Promise.resolve())};
    await TestBed.configureTestingModule({
      imports: [ActionModalComponent],
      providers: [
        {provide: NetworkService, useValue: network},
        {provide: NotificationService, useValue: notification},
        {provide: ContentLoaderService, useValue: contentLoader},
      ],
    }).compileComponents();
    service = TestBed.inject(ExtensionActionService);
    fixture = TestBed.createComponent(ActionModalComponent);
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement;
  const open = async (a: ClientExtensionAction): Promise<void> => {
    await service.click(a, media);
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

  it('should do nothing for an indicator', async () => {
    await service.click({...action('indicator', {}), action: undefined}, media);
    expect(network.postJson).not.toHaveBeenCalled();
    expect(service.modal()).toBeNull();
  });
});
