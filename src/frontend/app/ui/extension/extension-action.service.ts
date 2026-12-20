import {Injectable, Injector, inject, signal} from '@angular/core';
import {MediaDTO} from '../../../../common/entities/MediaDTO';
import {UIActionRequestBody, UIFormData, UIGalleryActionRequestBody, UIGallerySectionData} from '../../../../common/entities/extension/IClientUIConfig';
import {ExtensionActionUtils} from '../../../../common/ExtensionActionUtils';
import {Utils} from '../../../../common/Utils';
import {errorMessage} from '../../../../common/entities/Error';
import {NetworkService} from '../../model/network/network.service';
import {NotificationService} from '../../model/notification.service';
import {ContentLoaderService} from '../gallery/contentLoader.service';
import {NavigationService} from '../../model/navigation.service';
import {ClientExtensionAction, ClientExtensionGalleryAction} from './extension.service';
import {ExtensionActionHelper} from './extension-action.helper';

/**
 * The action whose popup is open, with what it runs on: one media, or the page of the gallery.
 */
export type ExtensionActionModalData =
  { action: ClientExtensionAction, media: MediaDTO } |
  { action: ClientExtensionGalleryAction, content: UIGallerySectionData };

type FieldValue = string | number | boolean;

/**
 * Runs the actions of extensions, through their popup (form or element) if they have one.
 */
@Injectable({
  providedIn: 'root'
})
export class ExtensionActionService {
  private networkService = inject(NetworkService);
  private notificationService = inject(NotificationService);
  // the app component creates this service on start: the gallery's content loader (and the navigation) only when an action needs them
  private injector = inject(Injector);

  private readonly modalData = signal<ExtensionActionModalData | null>(null);
  /** The action whose popup is open. */
  public readonly modal = this.modalData.asReadonly();
  /** The error of the last submit of the popup. */
  public readonly error = signal<string | null>(null);
  public readonly running = signal(false);
  // the values of the keepValue fields, per extension, action and field
  private readonly keptValues = new Map<string, FieldValue>();

  private static keepKey(action: ExtensionActionModalData['action'], fieldId: string): string {
    return JSON.stringify([action.extensionId, action.id, fieldId]);
  }

  /**
   * Opens the popup, or runs the action straight away if it has none. An indicator (no action) does nothing.
   */
  public async click(action: ClientExtensionAction, media: MediaDTO): Promise<void> {
    await this.open({action, media});
  }

  /**
   * Like {@link click}, for a gallery action: it runs on the folder or search that is open.
   */
  public async clickGallery(action: ClientExtensionGalleryAction, content: UIGallerySectionData): Promise<void> {
    await this.open({action, content});
  }

  private async open(modal: ExtensionActionModalData): Promise<void> {
    const run = modal.action.action;
    if (!run) {
      return;
    }
    if (run.form || run.element) {
      this.error.set(null);
      this.modalData.set(modal);
      return;
    }
    try {
      await this.run(modal, {});
    } catch (e) {
      this.notificationService.error($localize`Action failed: ${errorMessage(e)}:message:`);
    }
  }

  /**
   * Runs the action of the open popup with the data of its form or element.
   * On success the popup closes; on an error it stays open with the message, and the promise rejects with it.
   */
  public async submit(data: unknown): Promise<void> {
    const modal = this.modalData();
    if (!modal) {
      throw new Error('No action popup is open');
    }
    if (this.running()) {
      throw new Error('The action is already running');
    }
    for (const field of modal.action.action?.form?.customFields ?? []) {
      if (field.keepValue) {
        this.keptValues.set(ExtensionActionService.keepKey(modal.action, field.id), (data as UIFormData).customFields?.[field.id] as FieldValue);
      }
    }
    this.running.set(true);
    this.error.set(null);
    try {
      await this.run(modal, data);
      this.modalData.set(null);
    } catch (e) {
      const message = errorMessage(e);
      this.error.set(message);
      throw new Error(message, {cause: e});
    } finally {
      this.running.set(false);
    }
  }

  public close(): void {
    this.modalData.set(null);
    this.error.set(null);
  }

  public getKeptValue(action: ExtensionActionModalData['action'], fieldId: string): FieldValue | undefined {
    return this.keptValues.get(ExtensionActionService.keepKey(action, fieldId));
  }

  /**
   * Calls the handler on the server; then `after`. Throws on an error, and nothing reloads.
   */
  private async run(modal: ExtensionActionModalData, data: unknown): Promise<void> {
    const action = modal.action;
    const body: UIActionRequestBody | UIGalleryActionRequestBody = 'media' in modal ? {
      items: [Utils.concatUrls(modal.media.directory.path, modal.media.directory.name, modal.media.name)],
      data
    } : ExtensionActionHelper.galleryRequestBody(modal.content, data);
    await this.networkService.postJson(ExtensionActionUtils.actionPath(action.extensionId, action.id), body);
    this.notificationService.success($localize`Action completed successfully`);
    switch (action.action?.after) {
      case 'reloadContent':
        // the action did succeed, so a failed reload is not its error
        await this.injector.get(ContentLoaderService).reloadCurrentContent().catch(console.error);
        break;
      case 'reloadSite':
        this.injector.get(NavigationService).reloadPage();
        break;
    }
  }
}
