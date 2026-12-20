import {Component, computed, inject, linkedSignal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {NavigationEnd, Router} from '@angular/router';
import {filter} from 'rxjs';
import {
  IClientMediaFields,
  UIActionElementEnvironment,
  UIFormData,
  UIFormField,
  UIGalleryActionElementEnvironment
} from '../../../../../common/entities/extension/IClientUIConfig';
import {FaceRegion} from '../../../../../common/entities/PhotoDTO';
import {ExtensionActionModalData, ExtensionActionService} from '../extension-action.service';
import {Utils} from '../../../../../common/Utils';
import {ElementComponent} from '../element/element.component';
import {NgTemplateOutlet} from '@angular/common';

type FieldValue = string | number | boolean;
type InputType = 'text' | 'number' | 'datetime-local';
type FormFields = NonNullable<UIFormData['fields']>;
/** The metadata fields that are objects: one input per property. */
type ObjectField = 'cameraData' | 'positionData' | 'size';
/** The metadata fields that are lists: one input per item. */
type ListField = 'keywords' | 'faces';
type ScalarField = Exclude<IClientMediaFields, ObjectField | ListField>;

/** A property of an object field. `path` is dotted for nested ones (e.g. GPSData.latitude). */
interface ObjectPart {
  path: string;
  label: string;
  type: InputType;
}

export type MetadataFieldRow =
  { kind: 'scalar', id: ScalarField, inputId: string, label: string, type: InputType, value: string | number } |
  {
    kind: 'object', id: ObjectField, label: string,
    parts: { path: string, inputId: string, label: string, type: InputType, value: string | number }[]
  } |
  { kind: 'list', id: ListField, label: string, editableList: boolean, items: { inputId: string, value: string }[] };

const OBJECT_FIELDS: ObjectField[] = ['cameraData', 'positionData', 'size'];
const LIST_FIELDS: ListField[] = ['keywords', 'faces'];
const NUMBER_FIELDS: ScalarField[] = ['bitRate', 'duration', 'fileSize', 'fps'];

/**
 * The creation date (UTC) as the value of a datetime-local input: the time the photo shows, in its own time zone
 * (UTC if it has none), like the info panel shows it.
 */
const toDateInput = (date: number | null | undefined, offset: string | undefined): string =>
  typeof date === 'number' && Number.isFinite(date) ? new Date(Utils.getLocalTimeMS(date, offset)).toISOString().slice(0, 19) : '';

/** The reverse of toDateInput(); null for an empty or invalid input. */
const fromDateInput = (value: string, offset: string | undefined): number | null => {
  const ms = Date.parse(value + 'Z') - (Utils.getOffsetMinutes(offset) ?? 0) * 60000;
  return value && Number.isFinite(ms) ? ms : null;
};

/** The input's text as the field's type; null for an empty number. */
const toValue = (type: InputType, value: string | number | null): string | number | null =>
  type === 'text' ? String(value ?? '') : value === null || value === '' ? null : Number(value);

const getPath = (obj: object | undefined, path: string): unknown =>
  path.split('.').reduce((o: unknown, k) => (o as Record<string, unknown> | undefined)?.[k], obj);

/** A copy of the object with the property set (null for a cleared number, so saving clears it). */
const setPath = <T extends object>(obj: T | undefined, path: string, value: unknown): T => {
  const [key, ...rest] = path.split('.');
  const copy = {...obj} as Record<string, unknown>;
  copy[key] = rest.length ? setPath(copy[key] as object | undefined, rest.join('.'), value) : value;
  return copy as T;
};

/**
 * The popup of the actions of extensions: the built-in form or the extension's element. One for the whole app.
 * It closes when another page opens: it would cover it.
 */
@Component({
  selector: 'app-extension-action-modal',
  host: {
    '(document:keydown.escape)': 'onEscape($event)'
  },
  templateUrl: './action-modal.component.html',
  styleUrl: './action-modal.component.css',
  imports: [FormsModule, ElementComponent, NgTemplateOutlet]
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

  private readonly objectParts: Record<ObjectField, ObjectPart[]> = {
    cameraData: [
      {path: 'make', label: $localize`Make`, type: 'text'},
      {path: 'model', label: $localize`Model`, type: 'text'},
      {path: 'lens', label: $localize`Lens`, type: 'text'},
      {path: 'ISO', label: $localize`ISO`, type: 'number'},
      {path: 'fStop', label: $localize`F-stop`, type: 'number'},
      {path: 'exposure', label: $localize`Exposure`, type: 'number'},
      {path: 'focalLength', label: $localize`Focal length`, type: 'number'}
    ],
    positionData: [
      {path: 'country', label: $localize`Country`, type: 'text'},
      {path: 'state', label: $localize`State`, type: 'text'},
      {path: 'city', label: $localize`City`, type: 'text'},
      {path: 'GPSData.latitude', label: $localize`Latitude`, type: 'number'},
      {path: 'GPSData.longitude', label: $localize`Longitude`, type: 'number'}
    ],
    size: [
      {path: 'width', label: $localize`Width`, type: 'number'},
      {path: 'height', label: $localize`Height`, type: 'number'}
    ]
  };

  readonly texts = computed((): {
    header: string, body: string, submitLabel: string,
    /** What the action runs on: a media or a folder by its name; null on a search (the page above shows it). */
    subject: { kind: 'media' | 'folder', name: string } | null
  } | null => {
    const modal = this.modal();
    if (!modal) {
      return null;
    }
    const form = modal.action.action?.form;
    let subject: { kind: 'media' | 'folder', name: string } | null = null;
    if ('media' in modal) {
      subject = {kind: 'media', name: modal.media.name};
    } else if (modal.content.directory !== null) {
      subject = {kind: 'folder', name: modal.content.directory.split('/').pop() || $localize`Home`};
    }
    return {
      header: form?.header || modal.action.label,
      body: form?.body ?? '',
      submitLabel: form?.submitLabel || $localize`Execute`,
      subject
    };
  });

  /** The element of the open action, with what it gets besides its root; null for a form popup. */
  readonly elementPopup = computed((): {
    extensionId: string, module: string,
    environment: Omit<UIActionElementEnvironment, 'root'> | Omit<UIGalleryActionElementEnvironment, 'root'>
  } | null => {
    const modal = this.modal();
    const module = modal?.action.action?.element;
    if (!modal || !module) {
      return null;
    }
    const run = {
      submit: (data: unknown) => this.extensionActionService.submit(data),
      close: () => this.close()
    };
    return {
      extensionId: modal.action.extensionId,
      module,
      environment: 'media' in modal ? {...run, items: [modal.media]} : {...run, content: modal.content}
    };
  });

  // reset for every new popup
  readonly formData = linkedSignal<UIFormData>(() => {
    const modal = this.modal();
    return modal ? this.initFormData(modal) : {};
  });

  readonly metadataFields = computed((): MetadataFieldRow[] => {
    const fields: FormFields = this.formData().fields ?? {};
    return (this.modal()?.action.action?.form?.fields ?? []).map((id): MetadataFieldRow => {
      const label = this.fieldLabels[id] || id;
      if (ActionModalComponent.isObjectField(id)) {
        return {
          kind: 'object', id, label,
          parts: this.objectParts[id].map(p => ({
            ...p,
            inputId: 'action-field-' + id + '-' + p.path.replace('.', '-'),
            value: (getPath(fields[id], p.path) as string | number | undefined) ?? ''
          }))
        };
      }
      if (ActionModalComponent.isListField(id)) {
        const values = id === 'faces' ? (fields.faces ?? []).map(f => f.name) : (fields.keywords ?? []);
        return {
          // faces belong to a region of the photo: they can only be renamed, not added or removed
          kind: 'list', id, label, editableList: id === 'keywords',
          items: values.map((value, i) => ({inputId: 'action-field-' + id + '-' + i, value}))
        };
      }
      if (id === 'creationDate') {
        return {
          kind: 'scalar', id, label, inputId: 'action-field-' + id, type: 'datetime-local',
          value: toDateInput(fields.creationDate, fields.creationDateOffset)
        };
      }
      return {
        kind: 'scalar', id, label, inputId: 'action-field-' + id,
        type: NUMBER_FIELDS.includes(id) ? 'number' : 'text',
        value: fields[id] ?? ''
      };
    });
  });

  readonly customFields = computed((): { field: UIFormField, inputId: string, value: FieldValue | undefined }[] =>
    (this.modal()?.action.action?.form?.customFields ?? []).map(field => ({
      field,
      inputId: 'action-custom-' + field.id,
      value: this.formData().customFields?.[field.id]
    })));

  readonly isFormValid = computed((): boolean =>
    // a face can't lose its name: that would remove it
    !(this.formData().fields?.faces ?? []).some(f => f.name.trim() === '') &&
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

  constructor() {
    inject(Router).events.pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => this.close());
  }

  private static isObjectField(id: IClientMediaFields): id is ObjectField {
    return (OBJECT_FIELDS as IClientMediaFields[]).includes(id);
  }

  private static isListField(id: IClientMediaFields): id is ListField {
    return (LIST_FIELDS as IClientMediaFields[]).includes(id);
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

  /**
   * Closes the popup. The key is handled: the page under it (e.g. the lightbox) doesn't close too.
   */
  onEscape(event: Event): void {
    if (this.modal()) {
      event.preventDefault();
      this.close();
    }
  }

  close(): void {
    if (this.modal()) {
      this.extensionActionService.close();
    }
  }

  submit(): void {
    if (!this.isFormValid()) {
      return;
    }
    const data = this.formData();
    const fields = data.fields;
    // empty keywords are the ones the user added but left empty
    const cleaned: UIFormData = !fields ? data : {
      ...data,
      fields: {
        ...fields,
        ...(fields.keywords ? {keywords: fields.keywords.filter(k => k.trim() !== '')} : {})
      }
    };
    // the popup shows the error
    this.extensionActionService.submit(cleaned).catch(() => undefined);
  }

  setField(id: ScalarField, value: string): void {
    if (id === 'creationDate') {
      this.updateFields(f => ({...f, creationDate: fromDateInput(value, f.creationDateOffset)!}));
      return;
    }
    this.updateFields(f => {
      const fields = {...f, [id]: toValue(NUMBER_FIELDS.includes(id) ? 'number' : 'text', value)};
      if (id === 'creationDateOffset' && 'creationDate' in f) {
        // a corrected time zone keeps the time the photo shows
        fields.creationDate = fromDateInput(toDateInput(f.creationDate, f.creationDateOffset), fields.creationDateOffset)!;
      }
      return fields;
    });
  }

  setObjectPart(id: ObjectField, path: string, value: string): void {
    const type = this.objectParts[id].find(p => p.path === path)?.type ?? 'text';
    this.updateFields(f => ({...f, [id]: setPath(f[id], path, toValue(type, value))}));
  }

  setListItem(id: ListField, index: number, value: string): void {
    this.updateFields(f => id === 'faces' ?
      {...f, faces: (f.faces ?? []).map((face, i) => i === index ? {...face, name: value} : face)} :
      {...f, keywords: (f.keywords ?? []).map((k, i) => i === index ? value : k)});
  }

  addKeyword(): void {
    this.updateFields(f => ({...f, keywords: [...(f.keywords ?? []), '']}));
  }

  removeKeyword(index: number): void {
    this.updateFields(f => ({...f, keywords: (f.keywords ?? []).filter((_, i) => i !== index)}));
  }

  setCustomField(id: string, value: FieldValue): void {
    this.formData.update(f => ({...f, customFields: {...f.customFields, [id]: value}}));
  }

  private updateFields(fn: (fields: FormFields) => FormFields): void {
    this.formData.update(f => ({...f, fields: fn(f.fields ?? {})}));
  }

  private initFormData(modal: ExtensionActionModalData): UIFormData {
    const form = modal.action.action?.form;
    const data: UIFormData = {};
    // only a media action has the metadata fields (the server rejects them on a gallery action)
    if (form?.fields && 'media' in modal) {
      // a copy: editing must not change the media of the grid
      const metadata = structuredClone(modal.media.metadata) as unknown as FormFields & { faces?: FaceRegion[] };
      data.fields = Object.fromEntries(form.fields.map(f => [f,
        metadata[f] ?? (ActionModalComponent.isListField(f) ? [] : ActionModalComponent.isObjectField(f) ? {} : undefined)
      ]));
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
