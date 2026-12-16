import {Component, DestroyRef, computed, forwardRef, inject, input, output, signal} from '@angular/core';
import {
  DatePatternFrequency,
  DatePatternSearch,
  DistanceSearch,
  ExtensionSearch,
  ListSearchQueryTypes,
  NegatableSearchQuery,
  OrientationSearch,
  RangeSearch,
  RangeSearchQueryTypes,
  SearchListQuery,
  SearchQueryDTO,
  SearchQueryTypes,
  SomeOfSearchQuery,
  TextSearch,
  TextSearchQueryMatchTypes,
  TextSearchQueryTypes,
} from '../../../../../../common/entities/SearchQueryDTO';
import {Utils} from '../../../../../../common/Utils';
import {
  ControlValueAccessor,
  FormsModule,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  type ValidationErrors,
  Validator
} from '@angular/forms';
import { DatePipe } from '@angular/common';
import {NgIconComponent} from '@ng-icons/core';
import {StringifySearchType} from '../../../../pipes/StringifySearchType';
import {TextSearchMatchingTypes} from './TextSearchMatchingTypes';
import {AutoCompleteService, RenderableAutoCompleteItem} from '../autocomplete.service';
import {AutoCompleteRenderItem} from '../AutoCompleteRenderItem';
import {GallerySearchAutoCompleteListComponent} from '../autocomplete-list/autocomplete-list.search.gallery.component';
import {Config} from '../../../../../../common/config/public/Config';
import {SearchQueryParserService} from '../search-query-parser.service';

// a type of the select: the app's own ones, then one per search keyword of the extensions (`extension:similar`)
interface QueryTypeOption {
  key: string;
  type: SearchQueryTypes;
  keyword?: string;
}

// a query builder has many rows, each with its own suggestion list
let nextSuggestionListId = 0;

@Component({
  selector: 'app-gallery-search-query-entry',
  templateUrl: './query-entry.search.gallery.component.html',
  styleUrl: './query-entry.search.gallery.component.css',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => GallerySearchQueryEntryComponent),
      multi: true,
    },
    {
      provide: NG_VALIDATORS,
      useExisting: forwardRef(() => GallerySearchQueryEntryComponent),
      multi: true,
    },
  ],
  imports: [
    FormsModule,
    NgIconComponent,
    DatePipe,
    StringifySearchType,
    GallerySearchAutoCompleteListComponent
]
})
export class GallerySearchQueryEntryComponent
  implements ControlValueAccessor, Validator {
  public readonly queryEntry = signal<SearchQueryDTO | undefined>(undefined);
  private static readonly HIDDEN_TYPES = [SearchQueryTypes.UNKNOWN_RELATION, SearchQueryTypes.media_ids,
    SearchQueryTypes.media_paths, SearchQueryTypes.extension];
  private readonly coreTypeOptions: QueryTypeOption[] = Utils.enumToArray(SearchQueryTypes)
    .filter((e): boolean => !GallerySearchQueryEntryComponent.HIDDEN_TYPES.includes(e.key))
    .map((e) => ({key: String(e.key), type: e.key}));
  private readonly parserService = inject(SearchQueryParserService);
  readonly typeOptions = computed((): QueryTypeOption[] => this.coreTypeOptions.concat(
    this.parserService.extensionKeywords().map((keyword) =>
      ({key: 'extension:' + keyword, type: SearchQueryTypes.extension, keyword}))));
  public SearchQueryTypes = SearchQueryTypes;
  public DatePatternFrequency = DatePatternFrequency;
  public TextSearchQueryMatchTypes = TextSearchQueryMatchTypes;
  readonly delete = output<void>();
  readonly id = input('NA');

  public readonly locationInputText = signal<string>('');

  // the suggestions of a text row: the values of the row's type
  private static readonly SUGGESTION_DELAY = 200; // ms; every request is a database query on the server
  private readonly autoCompleteService = inject(AutoCompleteService);
  readonly suggestions = signal<AutoCompleteRenderItem[]>([]);
  readonly highlightedSuggestion = signal(-1);
  readonly suggestionListId = 'query-entry-suggestions-' + nextSuggestionListId++;
  private mouseOverSuggestions = false;
  private textInFocus = false;
  private suggestionTimer: ReturnType<typeof setTimeout> | undefined;
  // only the latest request may show its server results
  private suggestionRequest = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.suggestionTimer));
  }

  onTextFocus(): void {
    this.textInFocus = true;
  }

  onTextBlur(): void {
    this.textInFocus = false;
    // a click on a suggestion takes the focus from the field before the click
    if (!this.mouseOverSuggestions) {
      this.closeSuggestions();
    }
  }

  // waits for a pause in the typing before it asks the server
  onTextInput(): void {
    clearTimeout(this.suggestionTimer);
    this.suggestionTimer = setTimeout(() => this.suggest().catch(console.error),
      GallerySearchQueryEntryComponent.SUGGESTION_DELAY);
  }

  setMouseOverSuggestions(value: boolean): void {
    this.mouseOverSuggestions = value;
  }

  pickSuggestionDown($event: Event): void {
    if (this.suggestions().length === 0) {
      return;
    }
    // the arrow would move the cursor to the end of the field
    $event.preventDefault();
    this.highlightedSuggestion.update((i) => Math.min(i + 1, this.suggestions().length - 1));
  }

  pickSuggestionUp($event: Event): void {
    if (this.suggestions().length === 0) {
      return;
    }
    $event.preventDefault();
    this.highlightedSuggestion.update((i) => Math.max(i - 1, 0));
  }

  // Enter takes the picked suggestion; without one it submits the form as before (e.g. searches in the search dialog)
  onTextEnter($event: Event): void {
    const item = this.suggestions()[this.highlightedSuggestion()];
    if (!item) {
      return;
    }
    $event.preventDefault();
    this.takeSuggestion(item);
  }

  // Escape closes the suggestions, not the dialog around the query builder
  onTextEscape($event: Event): void {
    if (this.suggestions().length === 0) {
      return;
    }
    $event.preventDefault();
    $event.stopPropagation();
    this.closeSuggestions();
  }

  takeSuggestion(item: AutoCompleteRenderItem): void {
    this.AsTextQuery.value = item.text;
    this.onChange();
    this.closeSuggestions();
  }

  private closeSuggestions(): void {
    clearTimeout(this.suggestionTimer);
    this.suggestionRequest++;
    this.mouseOverSuggestions = false;
    this.highlightedSuggestion.set(-1);
    this.suggestions.set([]);
  }

  private async suggest(): Promise<void> {
    const text = this.IsTextQuery || this.IsExtensionQuery ? (this.AsTextQuery.value ?? '').trim() : '';
    if (!Config.Search.AutoComplete.enabled || !this.textInFocus || text === '') {
      this.closeSuggestions();
      return;
    }
    const request = ++this.suggestionRequest;
    const type = this.queryEntry()?.type;
    // an extension suggests the values of its keyword itself, in the search box's event
    const term = this.IsExtensionQuery ? this.AsExtensionQuery.keyword + ':(' + text : '';
    const result = this.IsExtensionQuery
      ? await this.autoCompleteService.autoComplete({current: term, prev: '', text: term})
      : this.autoCompleteService.autoCompleteValues(text, type === SearchQueryTypes.any_text ? null : type ?? null);
    if (request !== this.suggestionRequest) {
      return;
    }
    this.showSuggestions(result.items, text);
    if (!result.more) {
      return;
    }
    const items = await result.more;
    if (request === this.suggestionRequest) {
      this.showSuggestions(items, text);
    }
  }

  private showSuggestions(items: RenderableAutoCompleteItem[], text: string): void {
    // the row takes only the value, so a value of several types (e.g. a keyword and a place) is listed once
    const values = new Set<string>();
    const unique = items.filter((item) => {
      if (values.has(item.value)) {
        return false;
      }
      values.add(item.value);
      return true;
    });
    const picked = this.suggestions()[this.highlightedSuggestion()]?.text;
    this.suggestions.set(unique.map((item) => new AutoCompleteRenderItem(item.value, text, item.type, item.value)));
    // the server results keep the suggestion picked meanwhile
    this.highlightedSuggestion.set(unique.findIndex((item) => item.value === picked));
  }

  get IsTextQuery(): boolean {
    const entry = this.queryEntry();
    return !!entry && TextSearchQueryTypes.includes(entry.type);
  }

  get IsExtensionQuery(): boolean {
    return this.queryEntry()?.type === SearchQueryTypes.extension;
  }

  get AsExtensionQuery(): ExtensionSearch {
    return this.queryEntry() as ExtensionSearch;
  }

  get SelectedTypeKey(): string {
    const entry = this.queryEntry();
    return entry?.type === SearchQueryTypes.extension ? 'extension:' + (entry as ExtensionSearch).keyword : String(entry?.type);
  }

  setTypeKey(key: string): void {
    const option = this.typeOptions().find((o) => o.key === key);
    const entry = this.queryEntry();
    if (!option || !entry) {
      return;
    }
    entry.type = option.type;
    if (option.keyword) {
      (entry as ExtensionSearch).keyword = option.keyword;
    } else {
      delete (entry as Partial<ExtensionSearch>).keyword;
    }
    this.onChangeType();
  }

  get IsListQuery(): boolean {
    const entry = this.queryEntry();
    return !!entry && ListSearchQueryTypes.includes(entry.type);
  }

  get IsRangeQuery(): boolean {
    const entry = this.queryEntry();
    return !!entry && RangeSearchQueryTypes.includes(entry.type);
  }

  get AsListQuery(): SearchListQuery {
    return this.queryEntry() as SearchListQuery;
  }

  public get AsRangeQuery(): RangeSearch {
    return this.queryEntry() as RangeSearch;
  }

  get AsOrientationQuery(): OrientationSearch {
    return this.queryEntry() as OrientationSearch;
  }

  get AsDatePatternQuery(): DatePatternSearch {
    return this.queryEntry() as DatePatternSearch;
  }

  get AsDistanceQuery(): DistanceSearch {
    return this.queryEntry() as DistanceSearch;
  }

  get AsSomeOfQuery(): SomeOfSearchQuery {
    return this.queryEntry() as SomeOfSearchQuery;
  }

  get AsTextQuery(): TextSearch {
    return this.queryEntry() as TextSearch;
  }

  // the matching types with their descriptions (shown as the option's tooltip)
  private readonly textMatchingTypes = TextSearchMatchingTypes.values
    .map(value => ({value, description: TextSearchMatchingTypes.getDescription(value, true)}));
  private readonly negatableMatchingTypes = ['=', '!='] //normal negatable query
    .map(value => ({value, description: TextSearchMatchingTypes.getDescription(value, false)}));
  // orientation has no negation: its opposite is the other orientation
  private readonly notNegatableMatchingTypes = this.negatableMatchingTypes.slice(0, 1);

  get MatchingTypes(): { value: string; description: string | undefined }[] {
    // a search term of an extension has one form, `similar:(red car)`
    if (this.IsListQuery || this.IsExtensionQuery) {
      return [];
    }
    if (this.IsTextQuery) {
      return this.textMatchingTypes;
    }
    if (this.queryEntry()?.type === SearchQueryTypes.orientation) {
      return this.notNegatableMatchingTypes;
    }
    return this.negatableMatchingTypes;
  }

  get SelectedMatchType(): string | undefined {
    if (this.IsTextQuery) {
      return TextSearchMatchingTypes.get(this.AsTextQuery);
    }
    return (this.queryEntry() as NegatableSearchQuery | undefined)?.negate ? '!=' : '=';
  }

  set SelectedMatchType(value: string) {
    if (this.IsListQuery) {
      return;
    }
    if (!this.IsTextQuery) {
      (this.queryEntry() as NegatableSearchQuery).negate = value.charAt(0) === '!';
      return;
    }
    TextSearchMatchingTypes.set(this.AsTextQuery, value);
  }

  // the field has no constraints, so it is always valid
  validate(): ValidationErrors | null {
    return null;
  }

  addQuery(): void {
    if (!this.IsListQuery) {
      return;
    }
    this.AsListQuery.list.push({
      type: SearchQueryTypes.any_text,
      value: '',
    } as TextSearch);
  }

  onChangeType(): void {
    // the suggestions were for the old type
    this.closeSuggestions();
    const entry = this.queryEntry();
    if (!entry) {
      return;
    }
    // a new type keeps only the fields of that type
    const deleteField = (key: string): void => {
      delete (entry as unknown as Record<string, unknown>)[key];
    };
    if (this.IsListQuery) {
      deleteField('value');
      this.AsListQuery.list = this.AsListQuery.list || [
        {type: SearchQueryTypes.any_text, value: ''} as TextSearch,
        {type: SearchQueryTypes.any_text, value: ''} as TextSearch,
      ];
    } else {
      deleteField('list');
    }
    if (!this.IsTextQuery && !this.IsExtensionQuery) {
      deleteField('value');
    }
    if (!this.IsTextQuery) {
      deleteField('matchType');
    }
    if (this.IsListQuery || this.IsExtensionQuery || entry.type === SearchQueryTypes.orientation) {
      deleteField('negate');
    }
    if (entry.type === SearchQueryTypes.distance) {
      this.AsDistanceQuery.distance = 1;
      // Initialize location input text
      if (this.AsDistanceQuery.from?.GPSData) {
        this.locationInputText.set(`${this.AsDistanceQuery.from.GPSData.latitude}, ${this.AsDistanceQuery.from.GPSData.longitude}`);
      } else {
        this.locationInputText.set(this.AsDistanceQuery.from?.value || '');
      }
    } else {
      deleteField('from');
      deleteField('distance');
    }

    if (this.IsRangeQuery) {
      if (this.AsRangeQuery.min !== undefined) {
        this.AsRangeQuery.min = isNaN(this.AsRangeQuery.min) ? 0 : this.AsRangeQuery.min;
      }
      if (this.AsRangeQuery.max !== undefined) {
        this.AsRangeQuery.max = isNaN(this.AsRangeQuery.max) ? 0 : this.AsRangeQuery.max;
      }

    }

    if (entry.type === SearchQueryTypes.orientation) {
      this.AsOrientationQuery.landscape = true;
    } else {
      deleteField('landscape');
    }


    if (entry.type === SearchQueryTypes.date_pattern) {
      this.AsDatePatternQuery.daysLength = 0;
      this.AsDatePatternQuery.frequency = DatePatternFrequency.every_year;
    } else {
      deleteField('daysLength');
      deleteField('frequency');
      deleteField('agoNumber');
    }
    this.onChange();
  }

  /**
   * Date inputs emit 'yyyy-MM-dd' strings, but RangeSearch expects UTC timestamps
   */
  onDateChange(field: 'min' | 'max', value: string): void {
    const parts = (value || '').split('-').map((t) => parseInt(t, 10));
    if (parts.length === 3 && parts.every((p) => !isNaN(p))) {
      this.AsRangeQuery[field] = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    } else {
      delete this.AsRangeQuery[field];
    }
    // keep the range valid: moving one end past the other drags the other end along
    const q = this.AsRangeQuery;
    if (q.min !== undefined && q.max !== undefined && q.min > q.max) {
      if (field === 'min') {
        q.max = q.min;
      } else {
        q.min = q.max;
      }
    }
    this.onChange();
  }

  onLocationInputChange(value: string): void {
    // Check if input matches coordinate pattern (number, number)
    const coordMatch = value.match(/^\s*(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)\s*$/);
    if (coordMatch) {
      // It's coordinates
      const latitude = parseFloat(coordMatch[1]);
      const longitude = parseFloat(coordMatch[2]);

      // Validate coordinate ranges
      if (latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
        this.AsDistanceQuery.from = {
          GPSData: {
            latitude,
            longitude
          }
        };
      } else {
        // Invalid coordinates, treat as text
        this.AsDistanceQuery.from = {value: value};
      }
    } else {
      // It's a location name
      this.AsDistanceQuery.from = {value: value};
    }

    this.locationInputText.set(value);
    this.onChange();
  }

  deleteItem(): void {
    this.delete.emit();
  }

  itemDeleted(index: number): void {
    this.AsListQuery.list.splice(index, 1);
    this.onChange();
  }

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  public onTouched(): void {
  }

  public writeValue(obj: SearchQueryDTO): void {
    this.queryEntry.set(obj);

    // Initialize location input text if this is a distance search
    if (obj?.type === SearchQueryTypes.distance) {
      const distanceSearch = obj as DistanceSearch;
      if (distanceSearch.from?.GPSData) {
        this.locationInputText.set(`${distanceSearch.from.GPSData.latitude}, ${distanceSearch.from.GPSData.longitude}`);
      } else {
        this.locationInputText.set(distanceSearch.from?.value || '');
      }
    }
  }

  registerOnChange(fn: (_: unknown) => void): void {
    this.propagateChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.propagateTouch = fn;
  }

  public onChange(): void {
    this.propagateChange(this.queryEntry());
  }


  // eslint-disable-next-line @typescript-eslint/no-empty-function
  private propagateChange = (_: unknown): void => {
  };

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  private propagateTouch = (_: unknown): void => {
  };
}
