import { Component, ElementRef, forwardRef, inject, input, output, viewChild, signal, computed } from '@angular/core';
import {Router} from '@angular/router';
import {AutoCompleteResult, AutoCompleteService, RenderableAutoCompleteItem,} from '../autocomplete.service';
import {MetadataSearchQueryTypes, SearchQueryTypes,} from '../../../../../../common/entities/SearchQueryDTO';
import {Config} from '../../../../../../common/config/public/Config';
import {ControlValueAccessor, FormsModule, NG_VALIDATORS, NG_VALUE_ACCESSOR, type ValidationErrors, Validator} from '@angular/forms';
import {AutoCompleteRenderItem} from '../AutoCompleteRenderItem';

import {NgIconComponent} from '@ng-icons/core';

// the navbar and the search modal can show a search field at the same time
let nextAutoCompleteListId = 0;

@Component({
  selector: 'app-gallery-search-field-base',
  templateUrl: './search-field-base.gallery.component.html',
  styleUrl: './search-field-base.gallery.component.css',
  providers: [
    AutoCompleteService,
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => GallerySearchFieldBaseComponent),
      multi: true,
    },
    {
      provide: NG_VALIDATORS,
      useExisting: forwardRef(() => GallerySearchFieldBaseComponent),
      multi: true,
    },
  ],
  imports: [
    FormsModule,
    NgIconComponent
]
})
export class GallerySearchFieldBaseComponent
  implements ControlValueAccessor, Validator {
  private autoCompleteService = inject(AutoCompleteService);
  router = inject(Router);

  readonly placeholder = input<string | undefined>($localize `Search`);
  // the label of the Enter key of phone keyboards; only fields where Enter searches set it to 'search'
  readonly enterKeyHint = input<'search' | undefined>();
  readonly searchSubmit = output<void>();

  readonly searchField = viewChild.required<ElementRef>('SearchField');
  readonly searchHintField = viewChild.required<ElementRef>('SearchHintField');

  readonly autoCompleteRenders = signal<AutoCompleteRenderItem[]>([]);
  public readonly rawSearchText = signal('');
  readonly mouseOverAutoComplete = signal(false);
  readonly SearchQueryTypes: typeof SearchQueryTypes;
  public readonly MetadataSearchQueryTypes: {
    value: string;
    key: SearchQueryTypes;
  }[];
  public readonly highlightedAutoCompleteItem = signal(-1);
  readonly autoCompleteListId = 'autocomplete-list-' + nextAutoCompleteListId++;
  readonly inFocus = signal(false);
  private cache = {
    lastAutocomplete: '',
    lastInstantSearch: '',
  };
  private readonly autoCompleteItems = signal<RenderableAutoCompleteItem[]>([]);
  // the cursor of the field; null: at the end (e.g. after the text was set from outside)
  private readonly cursorPosition = signal<number | null>(null);
  private readonly cursor = computed((): number =>
    Math.min(this.cursorPosition() ?? this.rawSearchText().length, this.rawSearchText().length));
  // only the latest autocomplete request may show its server results
  private autoCompleteRequest = 0;

  constructor() {
    this.SearchQueryTypes = SearchQueryTypes;
    this.MetadataSearchQueryTypes = MetadataSearchQueryTypes.map(
      (v): { value: string; key: SearchQueryTypes } => ({
        key: v,
        value: SearchQueryTypes[v],
      })
    );
  }

  readonly SearchHint = computed((): string => {
    const rawSearchText = this.rawSearchText();
    const autoCompleteItems = this.autoCompleteItems();
    if (!rawSearchText) {
      return '';
    }
    // the hint field shows the text and the completion behind it, so it can only complete the end of the text
    if (
      !this.inFocus() ||
      !autoCompleteItems ||
      autoCompleteItems.length === 0 ||
      this.cursor() !== rawSearchText.length
    ) {
      return rawSearchText;
    }
    const itemIndex =
      this.highlightedAutoCompleteItem() < 0
        ? 0
        : this.highlightedAutoCompleteItem();
    const searchText = this.getAutocompleteToken();
    // the hint can only complete the typed word
    const queryHint = autoCompleteItems[itemIndex]?.queryHint ?? '';
    if (!queryHint.startsWith(searchText.current)) {
      return rawSearchText;
    }
    return rawSearchText + queryHint.substring(searchText.current.length);
  });

  // the word that ends at the cursor (without the brackets that open it) and the word before it
  getAutocompleteToken(): { current: string; prev: string } {
    const beforeCursor = this.rawSearchText().substring(0, this.cursor());
    if (beforeCursor.trim().length === 0) {
      return {current: '', prev: ''};
    }
    const tokens = beforeCursor.split(' ');
    return {
      current: tokens[tokens.length - 1].replace(/^\(+/, ''),
      prev: tokens.length > 2 ? tokens[tokens.length - 2].replace(/^\(+/, '') : '',
    };
  }

  // the text or the cursor changed
  onCursorMove(): void {
    this.cursorPosition.set(this.searchField().nativeElement.selectionStart);
    this.onSearchChange();
  }

  onSearchChange(): void {
    const afterCursor = this.rawSearchText().charAt(this.cursor());
    const beforeCursor = this.rawSearchText().substring(0, this.cursor()).trimEnd();
    // nothing to complete inside a word, and no 'and' to suggest at the start or right after a bracket
    if ((afterCursor !== '' && afterCursor !== ' ' && afterCursor !== ')') ||
      beforeCursor === '' || beforeCursor.endsWith('(')) {
      this.cache.lastAutocomplete = '';
      this.autoCompleteRequest++;
      this.autoCompleteItems.set([]);
      this.emptyAutoComplete();
      return;
    }
    const searchText = this.getAutocompleteToken();
    // the same word at another place of the text is asked again
    const cacheKey = (this.cursor() - searchText.current.length) + ':' + searchText.current;
    if (
      Config.Search.AutoComplete.enabled &&
      this.cache.lastAutocomplete !== cacheKey
    ) {
      this.cache.lastAutocomplete = cacheKey;
      this.autocomplete(searchText).catch(console.error);
    }
  }

  public setMouseOverAutoComplete(value: boolean): void {
    this.mouseOverAutoComplete.set(value);
  }

  onFocus(): void {
    this.inFocus.set(true);
  }

  public onFocusLost(): void {
    this.inFocus.set(false);
    if (this.mouseOverAutoComplete() === false) {
      this.autoCompleteRenders.set([]);
    }
  }

  applyHint($event: Event): void {
    const atEnd = ($event.target as HTMLInputElement).selectionStart === this.rawSearchText().length;
    // in the middle of the text, the arrow only takes a picked suggestion; otherwise it moves the cursor
    if (!atEnd && (this.highlightedAutoCompleteItem() < 0 || this.autoCompleteRenders().length === 0)) {
      return;
    }
    // if no item selected, apply hint
    if (this.highlightedAutoCompleteItem() < 0) {
      this.rawSearchText.set(this.SearchHint());
      this.onChange();
      this.showCursorAt(this.rawSearchText().length);
      return;
    }

    // force apply selected autocomplete item
    $event.preventDefault();
    this.applyAutoComplete(
      this.autoCompleteRenders()[this.highlightedAutoCompleteItem()]
    );
  }

  // replaces the word before the cursor with the suggestion
  applyAutoComplete(item: AutoCompleteRenderItem, $event?: Event): void {
    // the insert arrow sits in the suggestion, whose click also searches
    $event?.stopPropagation();
    const token = this.getAutocompleteToken();
    const text = this.rawSearchText();
    const before = text.substring(0, this.cursor() - token.current.length) + item.queryHint;
    this.rawSearchText.set(before + text.substring(this.cursor()));
    this.onChange();
    this.showCursorAt(before.length);
    this.emptyAutoComplete();
  }

  searchAutoComplete(item: AutoCompleteRenderItem): void {
    this.applyAutoComplete(item);

    if (!item.notSearchable) {
      this.searchSubmit.emit();
    }
  }

  // Escape closes the suggestions, also the ones still on their way
  closeAutoComplete(): void {
    this.autoCompleteRequest++;
    this.emptyAutoComplete();
  }

  setMouseOverAutoCompleteItem(i: number): void {
    this.highlightedAutoCompleteItem.set(i);
  }

  selectAutocompleteUp($event?: Event): void {
    this.keepCursorWhileSuggesting($event);
    if (this.highlightedAutoCompleteItem() > 0) {
      this.highlightedAutoCompleteItem.update((i) => i - 1);
    }
  }

  selectAutocompleteDown($event?: Event): void {
    this.keepCursorWhileSuggesting($event);
    if (
      this.highlightedAutoCompleteItem() < this.autoCompleteItems().length - 1
    ) {
      this.highlightedAutoCompleteItem.update((i) => i + 1);
    }
  }

  OnEnter(): boolean {
    // no autocomplete shown, just search whatever is there.
    if (
      this.autoCompleteRenders().length === 0 ||
      this.highlightedAutoCompleteItem() === -1
    ) {
      this.searchSubmit.emit();
      return false;
    }
    // search selected autocomplete
    this.searchAutoComplete(
      this.autoCompleteRenders()[this.highlightedAutoCompleteItem()]
    );
    return false;
  }

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  public onTouched(): void {
  }

  public writeValue(obj: string): void {
    this.rawSearchText.set(obj);
    this.cursorPosition.set(null);
  }

  registerOnChange(fn: (_: unknown) => void): void {
    this.propagateChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.propagateTouch = fn;
  }

  public onChange(): void {
    this.propagateChange(this.rawSearchText());
  }

  // the field has no constraints, so it is always valid
  validate(): ValidationErrors | null {
    return null;
  }

  Scrolled(): void {
    this.searchHintField().nativeElement.scrollLeft =
      this.searchField().nativeElement.scrollLeft;
  }

  // puts the cursor after the taken suggestion and scrolls the field there.
  // The text is written here, as ngModel writes it later and a changed value does not scroll the field.
  private showCursorAt(position: number): void {
    const field = this.searchField().nativeElement as HTMLInputElement;
    // the width of the text before the cursor: the scroll width of the field with only that text
    field.value = this.rawSearchText().substring(0, position);
    const cursorX = field.scrollWidth;
    field.value = this.rawSearchText();
    field.setSelectionRange(position, position);
    this.cursorPosition.set(position);
    // the suggestion only adds text, so the cursor can only end up right of the visible part
    if (cursorX > field.scrollLeft + field.clientWidth) {
      field.scrollLeft = cursorX - field.clientWidth;
    }
    this.Scrolled();
  }

  // up and down move the cursor to the start or the end of the field, which would leave the word of the suggestions
  private keepCursorWhileSuggesting($event?: Event): void {
    if (this.autoCompleteRenders().length > 0) {
      $event?.preventDefault();
    }
  }

  private emptyAutoComplete(): void {
    this.mouseOverAutoComplete.set(false);
    this.highlightedAutoCompleteItem.set(-1);
    this.autoCompleteRenders.set([]);
  }

  private async autocomplete(searchText: {
    current: string;
    prev: string;
  }): Promise<void> {
    if (!Config.Search.AutoComplete.enabled) {
      return;
    }

    if (this.rawSearchText().trim().length > 0) {
      // are we searching for anything?
      // a new request drops the server results of the previous one
      const request = ++this.autoCompleteRequest;
      let result: AutoCompleteResult;
      try {
        result = this.autoCompleteService.autoComplete(searchText);
        this.autoCompleteItems.set(result.items);
        this.showSuggestions(result.items, searchText.current);
      } catch (error) {
        console.error(error);
        return;
      }
      if (!result.more) {
        return;
      }
      const items = await result.more;
      if (request !== this.autoCompleteRequest) {
        return;
      }
      this.autoCompleteItems.set(items);
      this.showSuggestions(items, searchText.current, true);
    } else {
      this.emptyAutoComplete();
    }
  }

  // keepPick: the server results of the same word keep the suggestion picked meanwhile, if they still have it
  private showSuggestions(
    suggestions: RenderableAutoCompleteItem[],
    searchText: string,
    keepPick = false
  ): void {
    const picked = keepPick ? this.autoCompleteRenders()[this.highlightedAutoCompleteItem()]?.queryHint : undefined;
    this.emptyAutoComplete();
    this.autoCompleteRenders.set(suggestions.map((item: RenderableAutoCompleteItem): AutoCompleteRenderItem =>
      new AutoCompleteRenderItem(
        item.value,
        this.autoCompleteService.getPrefixLessSearchText(searchText),
        item.type,
        item.queryHint,
        item.notSearchable
      )
    ));
    if (picked !== undefined) {
      this.highlightedAutoCompleteItem.set(suggestions.findIndex((s) => s.queryHint === picked));
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  private propagateChange = (_: string): void => {
  };

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  private propagateTouch = (_: never): void => {
  };

}

