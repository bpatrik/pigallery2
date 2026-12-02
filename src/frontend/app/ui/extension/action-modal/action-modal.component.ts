import {Component, computed, inject, linkedSignal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {IClientMediaFields, UIFormData, UIFormField} from '../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionActionModalData, ExtensionActionService} from '../../../model/extension-action.service';

type FieldValue = string | number | boolean;

/**
 * The form popup of the actions of extensions. One for the whole app.
 */
@Component({
  selector: 'app-extension-action-modal',
  host: {
    '(document:keydown.escape)': 'close()'
  },
  templateUrl: './action-modal.component.html',
  styleUrl: './action-modal.component.css',
  imports: [FormsModule]
})
export class ActionModalComponent {
  private extensionActionService = inject(ExtensionActionService);

  readonly modal = this.extensionActionService.modal;
  readonly error = this.extensionActionService.error;
  readonly running = this.extensionActionService.running;

  private readonly fieldLabels: Record<IClientMediaFields, string> = {
    title: $localize`Title`,
    caption: $localize`Caption`,
    cameraData: $localize`Camera Data`,
    positionData: $localize`Position Data`,
    faces: $localize`Faces`,
    size: $localize`Size`,
    creationDate: $localize`Creation Date`,
    creationDateOffset: $localize`Creation Date Offset`,
    bitRate: $localize`Bit Rate`,
    duration: $localize`Duration`,
    fileSize: $localize`File Size`,
    fps: $localize`FPS`,
    keywords: $localize`Keywords`
  };

  readonly texts = computed((): { header: string, body: string, submitLabel: string, mediaName: string } | null => {
    const modal = this.modal();
    if (!modal) {
      return null;
    }
    const form = modal.action.action?.form;
    return {
      header: form?.header || modal.action.label,
      body: form?.body ?? '',
      submitLabel: form?.submitLabel || $localize`Execute`,
      mediaName: modal.media.name
    };
  });

  // reset for every new popup
  readonly formData = linkedSignal<UIFormData>(() => {
    const modal = this.modal();
    return modal ? this.initFormData(modal) : {};
  });

  readonly metadataFields = computed((): { id: IClientMediaFields, inputId: string, label: string, value: string | number }[] =>
    (this.modal()?.action.action?.form?.fields ?? []).map(id => ({
      id,
      inputId: 'action-field-' + id,
      label: this.fieldLabels[id] || id,
      value: this.formData().fields?.[id] ?? ''
    })));

  readonly customFields = computed((): { field: UIFormField, inputId: string, value: FieldValue | undefined }[] =>
    (this.modal()?.action.action?.form?.customFields ?? []).map(field => ({
      field,
      inputId: 'action-custom-' + field.id,
      value: this.formData().customFields?.[field.id]
    })));

  readonly isFormValid = computed((): boolean =>
    this.customFields().every(({field, value}) => {
      if (!field.required) {
        return true;
      }
      switch (field.type) {
        case 'boolean': // must be checked
          return !!value;
        case 'string':
          return !!value && String(value).trim() !== '';
        case 'number': // 0 is fine
          return value !== null && value !== undefined && value !== '';
      }
    }));

  private static getFieldValue(modal: ExtensionActionModalData, field: IClientMediaFields): string | number {
    const metadata = modal.media.metadata as unknown as Record<string, unknown>;
    switch (field) {
      case 'cameraData':
      case 'positionData':
      case 'size':
        return JSON.stringify(metadata[field] || {});
      case 'faces':
      case 'keywords':
        return JSON.stringify(metadata[field] || []);
      default:
        // numbers stay numbers, unless the user edits them
        return (metadata[field] as string | number | undefined) || '';
    }
  }

  private static getDefaultValue(type: UIFormField['type']): FieldValue {
    switch (type) {
      case 'number':
        return 0;
      case 'boolean':
        return false;
      default:
        return '';
    }
  }

  close(): void {
    if (this.modal()) {
      this.extensionActionService.close();
    }
  }

  submit(): void {
    if (this.isFormValid()) {
      this.extensionActionService.submit(this.formData()).catch(console.error);
    }
  }

  setField(id: IClientMediaFields, value: string): void {
    this.formData.update(f => ({...f, fields: {...f.fields, [id]: value}}));
  }

  setCustomField(id: string, value: FieldValue): void {
    this.formData.update(f => ({...f, customFields: {...f.customFields, [id]: value}}));
  }

  private initFormData(modal: ExtensionActionModalData): UIFormData {
    const form = modal.action.action?.form;
    const data: UIFormData = {};
    if (form?.fields) {
      data.fields = Object.fromEntries(form.fields.map(f => [f, ActionModalComponent.getFieldValue(modal, f)]));
    }
    if (form?.customFields) {
      data.customFields = Object.fromEntries(form.customFields.map(f => {
        const kept = f.keepValue ? this.extensionActionService.getKeptValue(modal.action, f.id) : undefined;
        return [f.id, kept ?? f.defaultValue ?? ActionModalComponent.getDefaultValue(f.type)];
      }));
    }
    return data;
  }
}
