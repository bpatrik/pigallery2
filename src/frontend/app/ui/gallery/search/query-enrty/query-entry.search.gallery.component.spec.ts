// load the client config first, like main.ts does; the component's enum translations import the private config
import '../../../../../../common/config/public/Config';
import {TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {NgIconComponent, provideIcons} from '@ng-icons/core';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {GallerySearchQueryEntryComponent} from './query-entry.search.gallery.component';
import {appIcons} from '../../../../icons';
import {AutoCompleteResult, AutoCompleteService, RenderableAutoCompleteItem} from '../autocomplete.service';
import {extensionSearchKeywords} from '../../../extension/extension-search-keywords';
import {
  ANDSearchQuery,
  ExtensionSearch,
  OrientationSearch,
  RatingSearch,
  SearchQueryDTO,
  SearchQueryTypes,
  TextSearch,
  TextSearchQueryMatchTypes
} from '../../../../../../common/entities/SearchQueryDTO';

describe('GallerySearchQueryEntryComponent', () => {

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the add icon of a list query', async () => {
    const warn = vi.spyOn(console, 'warn');
    await TestBed.configureTestingModule({
      imports: [GallerySearchQueryEntryComponent],
      providers: [provideIcons(appIcons)]
    }).compileComponents();
    const fixture = TestBed.createComponent(GallerySearchQueryEntryComponent);
    fixture.componentInstance.writeValue({
      type: SearchQueryTypes.AND,
      list: [
        {type: SearchQueryTypes.any_text, value: 'Árvíztűrő'} as TextSearch,
        {type: SearchQueryTypes.any_text, value: 'tükörfúrógép'} as TextSearch
      ]
    } as ANDSearchQuery);
    fixture.detectChanges();
    await fixture.whenStable();

    const iconNames = fixture.debugElement.queryAll(By.directive(NgIconComponent))
      .map(d => (d.componentInstance as NgIconComponent).name());
    expect(iconNames).toContain('ionAddOutline');
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('No icon named'));
  });

  const create = async (query: SearchQueryDTO) => {
    await TestBed.configureTestingModule({
      imports: [GallerySearchQueryEntryComponent],
      providers: [provideIcons(appIcons)]
    }).compileComponents();
    const fixture = TestBed.createComponent(GallerySearchQueryEntryComponent);
    fixture.componentInstance.writeValue(query);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  };
  const relationSelect = (fixture: Awaited<ReturnType<typeof create>>): HTMLSelectElement =>
    fixture.debugElement.query(By.css('#negateNA')).nativeElement as HTMLSelectElement;
  const selectedText = (select: HTMLSelectElement): string | undefined =>
    select.selectedIndex === -1 ? undefined : select.options[select.selectedIndex].textContent?.trim();

  it('shows the relation of a range query', async () => {
    const fixture = await create({type: SearchQueryTypes.rating, min: 1, max: 2} as RatingSearch);
    expect(fixture.componentInstance.SelectedMatchType).toBe('=');
    expect(selectedText(relationSelect(fixture))).toBe('=');
  });

  it('shows the negated relation of a range query', async () => {
    const fixture = await create({type: SearchQueryTypes.rating, min: 1, max: 2, negate: true} as RatingSearch);
    expect(fixture.componentInstance.SelectedMatchType).toBe('!=');
    expect(selectedText(relationSelect(fixture))).toBe('!=');
  });

  it('keeps != selected on a range query', async () => {
    const fixture = await create({type: SearchQueryTypes.rating, min: 1, max: 2} as RatingSearch);
    fixture.componentInstance.SelectedMatchType = '!=';
    fixture.detectChanges();
    await fixture.whenStable();
    expect((fixture.componentInstance.queryEntry() as RatingSearch).negate).toBe(true);
    expect(selectedText(relationSelect(fixture))).toBe('!=');
  });

  it('shows a relation after switching from a list query to a range query', async () => {
    const fixture = await create({
      type: SearchQueryTypes.OR,
      list: [
        {type: SearchQueryTypes.any_text, value: 'a'} as TextSearch,
        {type: SearchQueryTypes.any_text, value: 'b'} as TextSearch
      ]
    } as SearchQueryDTO);
    fixture.componentInstance.queryEntry()!.type = SearchQueryTypes.rating;
    fixture.componentInstance.onChangeType();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(selectedText(relationSelect(fixture))).toBe('=');
  });

  it('drops the text-only fields when switching from a text query to a range query', async () => {
    const fixture = await create({type: SearchQueryTypes.keyword, value: 'a', negate: true, matchType: TextSearchQueryMatchTypes.exact_match} as TextSearch);
    fixture.componentInstance.queryEntry()!.type = SearchQueryTypes.rating;
    fixture.componentInstance.onChangeType();
    expect(fixture.componentInstance.queryEntry()).toEqual({type: SearchQueryTypes.rating, negate: true});
  });

  it('offers no negation for orientation, as it has none', async () => {
    const fixture = await create({type: SearchQueryTypes.orientation, landscape: true} as OrientationSearch);
    expect(fixture.componentInstance.MatchingTypes.map(m => m.value)).toEqual(['=']);
    expect(selectedText(relationSelect(fixture))).toBe('=');
  });
});

// a text row suggests the values of its type
describe('GallerySearchQueryEntryComponent - suggestions', () => {

  const item = (value: string, type: SearchQueryTypes): RenderableAutoCompleteItem =>
    ({value, type, queryHint: value});

  const setUp = async (entry: TextSearch, serverItems: RenderableAutoCompleteItem[]) => {
    const autoCompleteValues = vi.fn((): AutoCompleteResult => ({items: [], more: Promise.resolve(serverItems)}));
    await TestBed.configureTestingModule({
      imports: [GallerySearchQueryEntryComponent],
      providers: [provideIcons(appIcons), {provide: AutoCompleteService, useValue: {autoCompleteValues}}]
    }).compileComponents();
    const fixture = TestBed.createComponent(GallerySearchQueryEntryComponent);
    const changes = vi.fn();
    fixture.componentInstance.registerOnChange(changes);
    fixture.componentInstance.writeValue(entry);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const input = element.querySelector('input[type="text"]') as HTMLInputElement;
    input.dispatchEvent(new Event('focus'));
    // fixture.whenStable() waits for the faked timers, so the helpers run the timers and the change detection themselves
    vi.useFakeTimers();
    const settle = async (ms = 1): Promise<void> => {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    };
    const type = async (text: string): Promise<void> => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await settle();
    };
    // the row waits for a pause in the typing
    const pause = async (): Promise<void> => {
      await settle(200);
      await settle();
    };
    const press = async (key: string): Promise<KeyboardEvent> => {
      const event = new KeyboardEvent('keydown', {key, cancelable: true, bubbles: true});
      input.dispatchEvent(event);
      await settle();
      return event;
    };
    const shown = (): string[] =>
      Array.from(element.querySelectorAll('.autocomplete-item'), (e) => (e.textContent ?? '').trim());
    return {fixture, settle, component: fixture.componentInstance, element, input, autoCompleteValues, changes, type, pause, press, shown};
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should suggest the keywords in a keyword row once the typing pauses', async () => {
    const {autoCompleteValues, type, pause, shown} = await setUp(
      {type: SearchQueryTypes.keyword, value: ''} as TextSearch,
      [item('Árvíztűrő', SearchQueryTypes.keyword), item('Árnyék', SearchQueryTypes.keyword)]);

    await type('Á');
    await type('Ár');
    expect(autoCompleteValues).not.toHaveBeenCalled();
    await pause();

    expect(autoCompleteValues).toHaveBeenCalledTimes(1);
    expect(autoCompleteValues).toHaveBeenCalledWith('Ár', SearchQueryTypes.keyword);
    expect(shown()).toEqual(['Árvíztűrő', 'Árnyék']);
  });

  it('should suggest any type in an any text row, and a value of several types once', async () => {
    const {autoCompleteValues, type, pause, shown} = await setUp(
      {type: SearchQueryTypes.any_text, value: ''} as TextSearch,
      [item('Tükör', SearchQueryTypes.keyword), item('Tükör', SearchQueryTypes.position), item('Tükörfúrógép', SearchQueryTypes.caption)]);

    await type('Tük');
    await pause();

    expect(autoCompleteValues).toHaveBeenCalledWith('Tük', null);
    expect(shown()).toEqual(['Tükör', 'Tükörfúrógép']);
  });

  it('should fill in the value of a clicked suggestion', async () => {
    const entry = {type: SearchQueryTypes.person, value: ''} as TextSearch;
    const {element, input, changes, type, pause, shown, settle} = await setUp(entry, [item('Ödön Álmos', SearchQueryTypes.person)]);
    await type('Ödö');
    await pause();

    (element.querySelector('.autocomplete-item') as HTMLElement).click();
    await settle();

    expect(entry.value).toBe('Ödön Álmos');
    expect(input.value).toBe('Ödön Álmos');
    expect(changes).toHaveBeenLastCalledWith(entry);
    expect(shown()).toEqual([]);
  });

  it('should take the suggestion picked with the arrow keys on Enter, instead of submitting the form', async () => {
    const entry = {type: SearchQueryTypes.keyword, value: ''} as TextSearch;
    const {type, pause, press} = await setUp(entry, [item('Árnyék', SearchQueryTypes.keyword), item('Árvíztűrő', SearchQueryTypes.keyword)]);
    await type('Ár');
    await pause();

    expect((await press('ArrowDown')).defaultPrevented).toBe(true);
    await press('ArrowDown');
    await press('ArrowUp');
    await press('ArrowDown');
    const enter = await press('Enter');

    expect(enter.defaultPrevented).toBe(true);
    expect(entry.value).toBe('Árvíztűrő');
  });

  it('should submit the form on Enter when no suggestion is picked', async () => {
    const {type, pause, press} = await setUp({type: SearchQueryTypes.keyword, value: ''} as TextSearch, [item('Árnyék', SearchQueryTypes.keyword)]);
    await type('Ár');
    await pause();

    expect((await press('Enter')).defaultPrevented).toBe(false);
  });

  // the query builder is in a dialog that Escape closes
  it('should close the suggestions on Escape, and only then keep the Escape from the dialog', async () => {
    const {type, pause, press, shown} = await setUp({type: SearchQueryTypes.keyword, value: ''} as TextSearch, [item('Árnyék', SearchQueryTypes.keyword)]);
    await type('Ár');
    await pause();
    const dialog = vi.fn();
    document.addEventListener('keydown', dialog);

    await press('Escape');
    expect(shown()).toEqual([]);
    expect(dialog).not.toHaveBeenCalled();

    await press('Escape');
    expect(dialog).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', dialog);
  });

  it('should not suggest after the field lost the focus', async () => {
    const {input, autoCompleteValues, type, pause, shown} = await setUp({type: SearchQueryTypes.keyword, value: ''} as TextSearch, [item('Árnyék', SearchQueryTypes.keyword)]);
    await type('Ár');
    input.dispatchEvent(new Event('blur'));
    await pause();

    expect(autoCompleteValues).not.toHaveBeenCalled();
    expect(shown()).toEqual([]);
  });

  it('should close the suggestions when the row gets another type', async () => {
    const {component, type, pause, shown, settle} = await setUp({type: SearchQueryTypes.keyword, value: ''} as TextSearch, [item('Árnyék', SearchQueryTypes.keyword)]);
    await type('Ár');
    await pause();
    expect(shown().length).toBe(1);

    component.queryEntry()!.type = SearchQueryTypes.position;
    component.onChangeType();
    await settle();

    expect(shown()).toEqual([]);
  });
});

// a search keyword of an extension is a row type of its own
describe('GallerySearchQueryEntryComponent - search keywords of extensions', () => {

  const setUp = async (entry: SearchQueryDTO) => {
    const autoComplete = vi.fn(async (): Promise<AutoCompleteResult> =>
      ({items: [], more: Promise.resolve([{value: 'red car', queryHint: 'similar:(red car)'}])}));
    await TestBed.configureTestingModule({
      imports: [GallerySearchQueryEntryComponent],
      providers: [provideIcons(appIcons),
        {provide: AutoCompleteService, useValue: {autoComplete}}]
    }).compileComponents();
    extensionSearchKeywords.set(['similar']);
    const fixture = TestBed.createComponent(GallerySearchQueryEntryComponent);
    const changes = vi.fn();
    fixture.componentInstance.registerOnChange(changes);
    fixture.componentInstance.writeValue(entry);
    fixture.detectChanges();
    await fixture.whenStable();
    return {fixture, component: fixture.componentInstance, element: fixture.nativeElement as HTMLElement, autoComplete, changes};
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    extensionSearchKeywords.set([]);
  });

  it('should offer the keyword as a type, without the media lists, and with one value field and no matching type', async () => {
    const {fixture, component, element} = await setUp({type: SearchQueryTypes.any_text, value: 'red car'} as TextSearch);
    const options = Array.from((element.querySelector('#searchTypeNA') as HTMLSelectElement).options, o => o.textContent?.trim());
    expect(options).toContain('similar');
    expect(component.typeOptions().map(o => o.type)).not.toContain(SearchQueryTypes.media_ids);
    expect(component.typeOptions().map(o => o.type)).not.toContain(SearchQueryTypes.media_paths);

    component.setTypeKey('extension:similar');
    fixture.detectChanges();
    await fixture.whenStable();
    // the value stays, the text-only fields go
    expect(component.queryEntry()).toEqual({type: SearchQueryTypes.extension, keyword: 'similar', value: 'red car'} as ExtensionSearch);
    expect(element.querySelector('#negateNA')).toBeNull();
    expect((element.querySelector('#searchFieldNA') as HTMLInputElement).value).toBe('red car');
    expect(component.SelectedTypeKey).toBe('extension:similar');

    component.setTypeKey(String(SearchQueryTypes.keyword));
    expect(component.queryEntry()).toEqual({type: SearchQueryTypes.keyword, value: 'red car'} as TextSearch);
  });

  it('should ask the extensions for the values of the keyword', async () => {
    const {fixture, component, element, autoComplete} = await setUp(
      {type: SearchQueryTypes.extension, keyword: 'similar', value: ''} as ExtensionSearch);
    const input = element.querySelector('#searchFieldNA') as HTMLInputElement;
    input.dispatchEvent(new Event('focus'));
    vi.useFakeTimers();
    input.value = 'red c';
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(250);
    fixture.detectChanges();

    expect(autoComplete).toHaveBeenCalledWith({current: 'similar:(red c', prev: '', text: 'similar:(red c'});
    expect(component.suggestions().map(s => s.text)).toEqual(['red car']);
    component.takeSuggestion(component.suggestions()[0]);
    expect(component.queryEntry()).toEqual({type: SearchQueryTypes.extension, keyword: 'similar', value: 'red car'} as ExtensionSearch);
  });
});
