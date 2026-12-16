import {TestBed} from '@angular/core/testing';
import {AutoCompleteService, RenderableAutoCompleteItem} from './autocomplete.service';
import {NetworkService} from '../../../model/network/network.service';
import {GalleryCacheService} from '../cache.gallery.service';
import {IAutoCompleteItem} from '../../../../../common/entities/AutoCompleteItem';
import {SearchQueryTypes} from '../../../../../common/entities/SearchQueryDTO';
import {extensionSearchKeywords} from '../../extension/extension-search-keywords';
import {extensionClientEvents} from '../../extension/extension-client-events';
import {IExtensionAfterEventHandler, IExtensionBeforeEventHandler} from '../../../../../common/entities/extension/IExtensionEvent';
import {ExtensionAutoCompleteInput, ExtensionAutoCompleteResult} from '../../../../../common/entities/extension/IClientUIConfig';

// stores the server answers like the localStorage based cache
class FakeGalleryCacheService {
  items = new Map<string, IAutoCompleteItem[]>();

  getAutoComplete(text: string, type: SearchQueryTypes | null | undefined): IAutoCompleteItem[] | null {
    return this.items.get(type + ':' + text) ?? null;
  }

  setAutoComplete(text: string, type: SearchQueryTypes | null | undefined, items: IAutoCompleteItem[]): void {
    this.items.set(type + ':' + text, items);
  }
}

// #1309, CUJ 21: the suggestions of the search bar
// (the typed texts and the suggestions have accents on purpose: they must survive the request, the sorting and the cache)
describe('AutoCompleteService', () => {
  let service: AutoCompleteService;
  let cache: FakeGalleryCacheService;
  let getJson: ReturnType<typeof vi.fn>;
  let serverItems: IAutoCompleteItem[];

  // the search keywords of the extensions (ui-config)
  const searchKeywords = extensionSearchKeywords;
  const ac = (current: string, prev = '', text = current) => service.autoComplete({current, prev, text});
  const values = (items: RenderableAutoCompleteItem[]): string[] => items.map(i => i.value);
  const hints = (items: RenderableAutoCompleteItem[]): string[] => items.map(i => i.queryHint);

  beforeEach(() => {
    serverItems = [];
    getJson = vi.fn(() => Promise.resolve(serverItems));
    TestBed.configureTestingModule({
      providers: [
        {provide: NetworkService, useValue: {getJson}},
        {provide: GalleryCacheService, useClass: FakeGalleryCacheService},
      ]
    });
    searchKeywords.set([]);
    service = TestBed.inject(AutoCompleteService);
    cache = TestBed.inject(GalleryCacheService) as unknown as FakeGalleryCacheService;
  });

  afterEach(() => {
    // the keywords and the events are one set for the whole page
    searchKeywords.set([]);
  });

  it('should suggest "and" for an empty search, but not twice', async () => {
    const result = await ac('', 'lake');
    expect(result.items).toEqual([{value: 'and', queryHint: 'and', notSearchable: true}]);
    // `more` is always there: without a server call it has the same items
    expect(await result.more).toEqual(result.items);
    expect((await ac('', 'and')).items).toEqual([]);
    expect(getJson).not.toHaveBeenCalled();
  });

  it('should suggest the keywords that start with the typed text', async () => {
    const items = (await ac('pe')).items;
    expect(values(items)).toEqual(expect.arrayContaining(['person:', 'person-count<=9']));
    expect(items.every(i => i.notSearchable)).toBe(true);
    expect(values(items)).not.toContain('keyword:');
  });

  it('should suggest the rating values without asking the server', async () => {
    const result = await ac('rating:');
    expect(values(result.items)).toEqual(expect.arrayContaining(['rating:1', 'rating:5', 'rating:1..5']));
    expect(await result.more).toEqual(result.items);
    expect(getJson).not.toHaveBeenCalled();
  });

  it('should ask the server for a text with accents and sort the persons first', async () => {
    serverItems = [
      {value: 'Éclair', type: SearchQueryTypes.keyword},
      {value: 'Étienne', type: SearchQueryTypes.person},
      {value: 'Rue Étienne Marcel', type: SearchQueryTypes.position},
    ];
    const result = await ac('É');
    expect(getJson).toHaveBeenCalledWith('/autocomplete/' + encodeURIComponent('É'), {});

    const items = await result.more;
    // those that start with the text first, persons first among them; a later word that starts with it after them
    expect(values(items)).toEqual(['Étienne', 'Éclair', 'Rue Étienne Marcel']);
    expect(hints(items)).toEqual(['person:"Étienne"', 'keyword:"Éclair"', 'position:"Rue Étienne Marcel"']);
  });

  it('should ask the server for the type of the typed keyword', async () => {
    serverItems = [{value: 'Éclair', type: SearchQueryTypes.keyword}];
    const result = await ac('keyword:"Écl');
    expect(getJson).toHaveBeenCalledWith('/autocomplete/' + encodeURIComponent('Écl'), {type: SearchQueryTypes.keyword});
    expect(hints(await result.more)).toEqual(['keyword:"Éclair"']);
  });

  it('should keep the distance in the hint of a place', async () => {
    serverItems = [{value: 'Orléans', type: SearchQueryTypes.position}];
    const result = await ac('5-km-from:Orlé');
    expect(getJson).toHaveBeenCalledWith('/autocomplete/' + encodeURIComponent('Orlé'), {type: SearchQueryTypes.distance});
    expect(hints(await result.more)).toContain('5-km-from:"Orléans"');
  });

  it('should answer from the cache without asking the server again', async () => {
    serverItems = [{value: 'Étienne', type: SearchQueryTypes.person}];
    await (await ac('Ét')).more;
    expect(cache.getAutoComplete('Ét', null)).toEqual(serverItems);

    const result = await ac('Ét');
    expect(hints(result.items)).toEqual(['person:"Étienne"']);
    expect(getJson).toHaveBeenCalledTimes(1);
  });

  // a text row of the query builder
  it('should suggest only the values of the type of a query builder row', async () => {
    serverItems = [{value: 'Éclair', type: SearchQueryTypes.keyword}];
    const result = service.autoCompleteValues('Écl', SearchQueryTypes.keyword);

    expect(result.items).toEqual([]);
    expect(getJson).toHaveBeenCalledWith('/autocomplete/' + encodeURIComponent('Écl'), {type: SearchQueryTypes.keyword});
    expect(values(await result.more ?? [])).toEqual(['Éclair']);
  });

  it('should suggest the values of any type for an any text row', async () => {
    serverItems = [{value: 'Éclair', type: SearchQueryTypes.keyword}, {value: 'Éclat', type: SearchQueryTypes.position}];
    const result = service.autoCompleteValues('Écl', null);

    expect(getJson).toHaveBeenCalledWith('/autocomplete/' + encodeURIComponent('Écl'), {});
    expect(values(await result.more ?? [])).toEqual(['Éclair', 'Éclat']);
  });

  it('should not suggest the media lists, nobody types them', async () => {
    expect(values((await ac('i')).items)).not.toContain('ids:');
    expect(values((await ac('pa')).items)).not.toContain('paths:');
  });

  describe('search keywords of extensions', () => {
    beforeEach(() => {
      searchKeywords.set(['similar']);
    });

    it('should suggest the keyword, and not ask the server for its values', async () => {
      expect((await ac('sim')).items).toEqual([{value: 'similar:', queryHint: 'similar:', notSearchable: true}]);
      getJson.mockClear(); // 'sim' itself is plain text: the server suggests its matches
      const result = await ac('similar:(red c');
      expect(await result.more).toEqual(result.items);
      expect(getJson).not.toHaveBeenCalled();
    });

    it('should keep the words of an open bracket or quotation mark together', () => {
      expect(service.openExtensionTerm('dog and similar:(red c')).toBe('similar:(red c');
      expect(service.openExtensionTerm('similar:"red c')).toBe('similar:"red c');
      expect(service.openExtensionTerm('(similar:(Árvíztűrő t')).toBe('similar:(Árvíztűrő t');
      // closed, another word, or not the keyword
      expect(service.openExtensionTerm('similar:(red car) and d')).toBeNull();
      expect(service.openExtensionTerm('notsimilar:(red c')).toBeNull();
      expect(service.openExtensionTerm('keyword:(red c')).toBeNull();
    });

    it('should let an extension add its suggestions, or answer instead of the app', async () => {
      const events = extensionClientEvents.search.autoComplete;
      const seen: unknown[] = [];
      const after: IExtensionAfterEventHandler<[ExtensionAutoCompleteInput], ExtensionAutoCompleteResult> = async ({input: [box], output}) => {
        seen.push(box);
        if (!box.current.startsWith('similar:')) {
          return output;
        }
        return {...output, more: output.more.then(items => items.concat([{value: 'red car', queryHint: 'similar:(red car)'}]))};
      };
      events.after(after);
      onTestFinished(() => events.offAfter(after));
      const result = await ac('similar:(red c', 'and', 'dog and similar:(red c');
      expect(hints(await result.more)).toEqual(['similar:(red car)']);
      // the handler gets the whole text and the query of it (null while it can't be parsed)
      expect(seen).toEqual([{current: 'similar:(red c', prev: 'and', text: 'dog and similar:(red c', query: expect.anything()}]);

      const before: IExtensionBeforeEventHandler<[ExtensionAutoCompleteInput], ExtensionAutoCompleteResult> = async (input, event) => {
        if (input[0].current !== 'stop') {
          return input;
        }
        event.stopPropagation = true;
        return {items: [{value: 'mine', queryHint: 'mine'}], more: Promise.resolve([])};
      };
      events.before(before);
      onTestFinished(() => events.offBefore(before));
      expect(values((await ac('stop')).items)).toEqual(['mine']);
      expect(seen).toHaveLength(1); // the after handlers are skipped too
    });
  });
});
