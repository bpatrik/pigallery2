import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {GallerySearchFieldBaseComponent} from './search-field-base.gallery.component';
import {AutoCompleteResult, AutoCompleteService, RenderableAutoCompleteItem} from '../autocomplete.service';

describe('GallerySearchFieldBaseComponent - autocomplete', () => {

  const item = (value: string): RenderableAutoCompleteItem => ({value, queryHint: value});

  const deferred = () => {
    let resolve!: (items: RenderableAutoCompleteItem[]) => void;
    const promise = new Promise<RenderableAutoCompleteItem[]>((r) => resolve = r);
    return {promise, resolve};
  };

  const setUp = (results: AutoCompleteResult[]) => {
    const autoCompleteService = {
      autoComplete: vi.fn().mockImplementation(() => results.shift()),
      openExtensionTerm: (): null => null,
      getPrefixLessSearchText: (text: string): string => text,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([])]
    });
    // the component provides its own AutoCompleteService
    TestBed.overrideComponent(GallerySearchFieldBaseComponent, {
      set: {providers: [{provide: AutoCompleteService, useValue: autoCompleteService}]}
    });
    const component = TestBed.createComponent(GallerySearchFieldBaseComponent).componentInstance;
    return {component, autoCompleteService};
  };

  // the suggestions come one task later: autoComplete is async (the extensions' handlers run around it)
  const type = async (component: GallerySearchFieldBaseComponent, text: string): Promise<void> => {
    component.rawSearchText.set(text);
    component.onSearchChange();
    await new Promise((resolve) => setTimeout(resolve));
  };

  const values = (component: GallerySearchFieldBaseComponent): string[] =>
    component.autoCompleteRenders().map((r) => r.text);

  it('should show the keywords first, then the server results', async () => {
    const server = deferred();
    const {component} = setUp([{items: [item('árvíztűrő')], more: server.promise}]);

    await type(component, 'árv');
    expect(component.autoCompleteRenders().length).toBe(1);

    server.resolve([item('árvíztűrő'), item('árvácska')]);
    await vi.waitFor(() => expect(component.autoCompleteRenders().length).toBe(2));
  });

  it('should not let a late answer of an older request overwrite the newer results', async () => {
    const older = deferred();
    const newer = deferred();
    const {component, autoCompleteService} = setUp([
      {items: [], more: older.promise},
      {items: [], more: newer.promise},
    ]);

    await type(component, 'Ál');
    await type(component, 'Álmos');
    expect(autoCompleteService.autoComplete).toHaveBeenCalledTimes(2);

    newer.resolve([item('Álmos Ödön')]);
    await vi.waitFor(() => expect(component.autoCompleteRenders().length).toBe(1));

    older.resolve([item('Ál1'), item('Ál2')]);
    await older.promise;
    await new Promise((r) => setTimeout(r, 0));

    expect(values(component)).toEqual(['Álmos Ödön']);
  });
});

describe('GallerySearchFieldBaseComponent - autocomplete in the middle of the text', () => {

  const setUp = async () => {
    // suggests 'and' for an empty word, and 'Berkeley' for anything else
    const autoCompleteService = {
      autoComplete: vi.fn().mockImplementation((text: { current: string }): AutoCompleteResult => ({
        items: [text.current === '' ? {value: 'and', queryHint: 'and', notSearchable: true} : {value: 'Berkeley', queryHint: 'Berkeley'}],
        more: null
      })),
      openExtensionTerm: (): null => null,
      getPrefixLessSearchText: (text: string): string => text,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([])]
    });
    TestBed.overrideComponent(GallerySearchFieldBaseComponent, {
      set: {providers: [{provide: AutoCompleteService, useValue: autoCompleteService}]}
    });
    const fixture = TestBed.createComponent(GallerySearchFieldBaseComponent);
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input.search-text') as HTMLInputElement;
    input.dispatchEvent(new Event('focus'));
    return {fixture, component: fixture.componentInstance, input, autoCompleteService};
  };

  // types like a keyboard: the text changes and the cursor stays at the given place
  const typeAt = async (fixture: ComponentFixture<GallerySearchFieldBaseComponent>, input: HTMLInputElement,
                        text: string, cursor: number): Promise<void> => {
    input.value = text;
    input.setSelectionRange(cursor, cursor);
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };

  it('should suggest between two spaces', async () => {
    const {fixture, component, input, autoCompleteService} = await setUp();

    await typeAt(fixture, input, 'something  else', 10);

    expect(autoCompleteService.autoComplete).toHaveBeenLastCalledWith(expect.objectContaining({current: '', prev: ''}));
    expect(component.autoCompleteRenders().map((r) => r.text)).toEqual(['and']);
  });

  it('should suggest for the word typed right after a bracket', async () => {
    const {fixture, input, autoCompleteService} = await setUp();

    await typeAt(fixture, input, '(Ber  something', 4);

    expect(autoCompleteService.autoComplete).toHaveBeenLastCalledWith(expect.objectContaining({current: 'Ber', prev: ''}));
  });

  it('should suggest for the word before the cursor, also with accents', async () => {
    const {fixture, input, autoCompleteService} = await setUp();

    await typeAt(fixture, input, 'Árvíz and ((Tükör or b)', 17);

    expect(autoCompleteService.autoComplete).toHaveBeenLastCalledWith(expect.objectContaining({current: 'Tükör', prev: 'and'}));
  });

  it('should keep the prefix of a keyword search at the end of the text', async () => {
    const {fixture, input, autoCompleteService} = await setUp();

    await typeAt(fixture, input, 'a and keyword:"Ber', 18);

    expect(autoCompleteService.autoComplete).toHaveBeenLastCalledWith(expect.objectContaining({current: 'keyword:"Ber', prev: 'and'}));
  });

  it('should not suggest inside a word', async () => {
    const {fixture, input, autoCompleteService} = await setUp();

    await typeAt(fixture, input, 'Berkeley', 3);

    expect(autoCompleteService.autoComplete).not.toHaveBeenCalled();
  });

  it('should suggest again when only the cursor moves', async () => {
    const {fixture, component, input, autoCompleteService} = await setUp();
    await typeAt(fixture, input, 'Ber and something', 3);
    component.applyAutoComplete(component.autoCompleteRenders()[0]);
    await fixture.whenStable();
    expect(component.autoCompleteRenders().length).toBe(0);

    // clicks after 'and'
    input.setSelectionRange(12, 12);
    input.dispatchEvent(new Event('click'));
    await fixture.whenStable();

    expect(autoCompleteService.autoComplete).toHaveBeenLastCalledWith(expect.objectContaining({current: 'and', prev: ''}));
    expect(component.autoCompleteRenders().length).toBe(1);
  });

  it('should put the taken suggestion at the cursor and keep the rest of the text', async () => {
    const {fixture, component, input} = await setUp();
    await typeAt(fixture, input, '(Ber  something', 4);

    component.applyAutoComplete(component.autoCompleteRenders()[0]);
    await fixture.whenStable();

    expect(input.value).toBe('(Berkeley  something');
    expect(component.rawSearchText()).toBe('(Berkeley  something');
    expect(input.selectionStart).toBe(9);
  });

  it('should take the picked suggestion with the right arrow in the middle of the text', async () => {
    const {fixture, component, input} = await setUp();
    await typeAt(fixture, input, 'a Ber b', 5);
    component.selectAutocompleteDown();

    const arrow = new KeyboardEvent('keydown', {key: 'ArrowRight', cancelable: true});
    input.dispatchEvent(arrow);
    await fixture.whenStable();

    expect(input.value).toBe('a Berkeley b');
    expect(input.selectionStart).toBe(10);
    // the cursor does not move on by one
    expect(arrow.defaultPrevented).toBe(true);
  });

  // by default they move the cursor to the start or the end, away from the word of the suggestions
  it('should keep the cursor when the up and down arrows pick a suggestion', async () => {
    const {fixture, component, input} = await setUp();
    await typeAt(fixture, input, 'a Ber b', 5);

    const down = new KeyboardEvent('keydown', {key: 'ArrowDown', cancelable: true});
    input.dispatchEvent(down);
    const up = new KeyboardEvent('keydown', {key: 'ArrowUp', cancelable: true});
    input.dispatchEvent(up);
    await fixture.whenStable();

    expect(down.defaultPrevented).toBe(true);
    expect(up.defaultPrevented).toBe(true);
    expect(component.highlightedAutoCompleteItem()).toBe(0);
  });

  it('should move the cursor with the right arrow in the middle of the text when nothing is picked', async () => {
    const {fixture, input} = await setUp();
    await typeAt(fixture, input, 'a Ber b', 5);

    const arrow = new KeyboardEvent('keydown', {key: 'ArrowRight', cancelable: true});
    input.dispatchEvent(arrow);
    await fixture.whenStable();

    expect(input.value).toBe('a Ber b');
    expect(arrow.defaultPrevented).toBe(false);
  });

  // the grey hint can only complete the end of the text
  it('should show no inline hint in the middle of the text', async () => {
    const {fixture, component, input} = await setUp();

    await typeAt(fixture, input, 'a Ber b', 5);

    expect(component.autoCompleteRenders().length).toBe(1);
    expect(component.SearchHint()).toBe('a Ber b');
  });
});

describe('GallerySearchFieldBaseComponent - Enter key hint', () => {

  const setUp = async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([])]
    });
    TestBed.overrideComponent(GallerySearchFieldBaseComponent, {
      set: {providers: [{provide: AutoCompleteService, useValue: {}}]}
    });
    const fixture = TestBed.createComponent(GallerySearchFieldBaseComponent);
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input.search-text') as HTMLInputElement;
    return {fixture, input};
  };

  // the settings and the random link use the field too, where Enter does not search
  it('should not show a search key on phone keyboards by default', async () => {
    const {input} = await setUp();

    expect(input.hasAttribute('enterkeyhint')).toBe(false);
  });

  it('should show a search key on phone keyboards where Enter searches', async () => {
    const {fixture, input} = await setUp();

    fixture.componentRef.setInput('enterKeyHint', 'search');
    await fixture.whenStable();

    expect(input.getAttribute('enterkeyhint')).toBe('search');
  });
});

describe('GallerySearchFieldBaseComponent - suggestion list', () => {

  const item = (value: string, queryHint = value): RenderableAutoCompleteItem => ({value, queryHint});

  const setUp = async (results: AutoCompleteResult[]) => {
    const autoCompleteService = {
      autoComplete: vi.fn().mockImplementation(() => results.shift() ?? {items: [], more: null}),
      openExtensionTerm: (): null => null,
      getPrefixLessSearchText: (text: string): string => text,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([])]
    });
    TestBed.overrideComponent(GallerySearchFieldBaseComponent, {
      set: {providers: [{provide: AutoCompleteService, useValue: autoCompleteService}]}
    });
    const fixture = TestBed.createComponent(GallerySearchFieldBaseComponent);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const input = element.querySelector('input.search-text') as HTMLInputElement;
    input.dispatchEvent(new Event('focus'));
    const searches = vi.fn();
    fixture.componentInstance.searchSubmit.subscribe(searches);
    const type = async (text: string): Promise<void> => {
      input.value = text;
      input.setSelectionRange(text.length, text.length);
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    const press = async (key: string): Promise<KeyboardEvent> => {
      const event = new KeyboardEvent('keydown', {key, cancelable: true});
      input.dispatchEvent(event);
      await fixture.whenStable();
      return event;
    };
    return {fixture, component: fixture.componentInstance, element, input, searches, type, press};
  };

  it('should only fill in the suggestion with its insert arrow, not search', async () => {
    const {element, input, searches, type, fixture} = await setUp([{items: [item('Berkeley', 'position:"Berkeley"')], more: null}]);
    await type('Berk');

    (element.querySelector('.autocomplete-item .insert-button') as HTMLElement).click();
    await fixture.whenStable();

    expect(input.value).toBe('position:"Berkeley"');
    expect(searches).not.toHaveBeenCalled();
  });

  it('should search for a suggestion clicked on its text', async () => {
    const {element, searches, type, fixture} = await setUp([{items: [item('Berkeley', 'position:"Berkeley"')], more: null}]);
    await type('Berk');

    (element.querySelector('.autocomplete-item') as HTMLElement).click();
    await fixture.whenStable();

    expect(searches).toHaveBeenCalledTimes(1);
  });

  // the hint can only complete the typed word
  it('should show no inline hint for a picked suggestion that does not start with the typed word', async () => {
    const {component, type, press} = await setUp([{
      items: [item('and'), item('Antelope canyon', 'keyword:"Antelope canyon"'), item('England', 'position:"England"')],
      more: null
    }]);
    await type('a an');
    expect(component.SearchHint()).toBe('a and');

    await press('ArrowDown');
    expect(component.SearchHint()).toBe('a and');
    await press('ArrowDown');
    expect(component.SearchHint()).toBe('a an');
    await press('ArrowDown');
    expect(component.SearchHint()).toBe('a an');
  });

  it('should keep the hint field out of the tab order and of screen readers', async () => {
    const {element} = await setUp([]);

    const hint = element.querySelector('input.search-hint') as HTMLInputElement;

    expect(hint.getAttribute('tabindex')).toBe('-1');
    expect(hint.getAttribute('aria-hidden')).toBe('true');
  });

  it('should keep the picked suggestion when the server results arrive', async () => {
    let resolve!: (items: RenderableAutoCompleteItem[]) => void;
    const more = new Promise<RenderableAutoCompleteItem[]>((r) => resolve = r);
    const {component, type, press} = await setUp([{items: [item('Berkeley'), item('Berkley')], more}]);
    await type('Berk');
    await press('ArrowDown');
    await press('ArrowDown');
    expect(component.autoCompleteRenders()[component.highlightedAutoCompleteItem()].text).toBe('Berkley');

    resolve([item('Berk'), item('Berkeley'), item('Berkley')]);
    await vi.waitFor(() => expect(component.autoCompleteRenders().length).toBe(3));

    expect(component.autoCompleteRenders()[component.highlightedAutoCompleteItem()].text).toBe('Berkley');
  });

  // Enter would search for another suggestion than the one picked
  it('should pick nothing when the server results no longer have the picked suggestion', async () => {
    let resolve!: (items: RenderableAutoCompleteItem[]) => void;
    const more = new Promise<RenderableAutoCompleteItem[]>((r) => resolve = r);
    const {component, type, press} = await setUp([{items: [item('Berkeley'), item('Berkley')], more}]);
    await type('Berk');
    await press('ArrowDown');

    resolve([item('Berk'), item('Berkley')]);
    await vi.waitFor(() => expect(component.autoCompleteRenders().length).toBe(2));

    expect(component.highlightedAutoCompleteItem()).toBe(-1);
  });

  it('should close the suggestions on Escape and keep the text', async () => {
    const {component, input, type, press} = await setUp([{items: [item('Berkeley'), item('Berkley')], more: null}]);
    await type('Berk');
    await press('ArrowDown');

    await press('Escape');

    expect(component.autoCompleteRenders().length).toBe(0);
    expect(component.highlightedAutoCompleteItem()).toBe(-1);
    expect(input.value).toBe('Berk');
  });
});

describe('GallerySearchFieldBaseComponent - search keywords of extensions', () => {

  it('should ask for the whole open term of an extension keyword and replace all of it', async () => {
    const autoCompleteService = {
      autoComplete: vi.fn().mockImplementation((): AutoCompleteResult => ({
        items: [{value: 'red car', queryHint: 'similar:(red car)'}],
        more: null
      })),
      // like the real one with the keyword 'similar'
      openExtensionTerm: (text: string): string | null => /similar:\([^)]*$/.exec(text)?.[0] ?? null,
      getPrefixLessSearchText: (text: string): string => text,
    };
    TestBed.configureTestingModule({providers: [provideRouter([])]});
    TestBed.overrideComponent(GallerySearchFieldBaseComponent, {
      set: {providers: [{provide: AutoCompleteService, useValue: autoCompleteService}]}
    });
    const fixture = TestBed.createComponent(GallerySearchFieldBaseComponent);
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input.search-text') as HTMLInputElement;
    input.dispatchEvent(new Event('focus'));
    input.value = 'dog and similar:(red c';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));

    expect(autoCompleteService.autoComplete).toHaveBeenLastCalledWith(
      {current: 'similar:(red c', prev: 'and', text: 'dog and similar:(red c'});
    const component = fixture.componentInstance;
    component.applyAutoComplete(component.autoCompleteRenders()[0]);
    await fixture.whenStable();
    expect(component.rawSearchText()).toBe('dog and similar:(red car)');
  });
});
