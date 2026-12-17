import {TestBed} from '@angular/core/testing';
import {AutoCompleteService, RenderableAutoCompleteItem} from './autocomplete.service';
import {NetworkService} from '../../../model/network/network.service';
import {extensionClientEvents} from '../../extension/extension-client-events';
import {ExtensionEvent} from '../../../../../common/ExtensionEvent';
import {IExtensionAfterEventHandler, IExtensionBeforeEventHandler} from '../../../../../common/entities/extension/IExtensionEvent';
import {ExtensionAutoCompleteInput} from '../../../../../common/entities/extension/IClientUIConfig';
import {GalleryCacheService} from '../cache.gallery.service';
import {IAutoCompleteItem} from '../../../../../common/entities/AutoCompleteItem';
import {SearchQueryTypes} from '../../../../../common/entities/SearchQueryDTO';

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
    service = TestBed.inject(AutoCompleteService);
    cache = TestBed.inject(GalleryCacheService) as unknown as FakeGalleryCacheService;
  });

  it('should suggest "and" for an empty search, but not twice', async () => {
    expect(await service.autoComplete({current: '', prev: 'lake'})).toEqual({
      items: [{value: 'and', queryHint: 'and', notSearchable: true}],
      more: null
    });
    expect((await service.autoComplete({current: '', prev: 'and'})).items).toEqual([]);
    expect(getJson).not.toHaveBeenCalled();
  });

  it('should suggest the keywords that start with the typed text', async () => {
    const items = (await service.autoComplete({current: 'pe', prev: ''})).items;
    expect(values(items)).toEqual(expect.arrayContaining(['person:', 'person-count<=9']));
    expect(items.every(i => i.notSearchable)).toBe(true);
    expect(values(items)).not.toContain('keyword:');
  });

  it('should suggest the keywords with two values together with their values', async () => {
    const suggest = async (current: string): Promise<string[]> => values((await service.autoComplete({current, prev: ''})).items);
    expect(await suggest('type:')).toEqual(['type:photo', 'type:video']);
    expect(await suggest('type:v')).toEqual(['type:video']);
    expect(await suggest('orientation:')).toEqual(['orientation:landscape', 'orientation:portrait']);
    expect(getJson).not.toHaveBeenCalled();
    // the values are not keywords
    for (const value of ['photo', 'video', 'landscape', 'portrait']) {
      expect(await suggest(value)).not.toContain(value + ':');
    }
  });

  it('should suggest the rating values without asking the server', async () => {
    const result = await service.autoComplete({current: 'rating:', prev: ''});
    expect(values(result.items)).toEqual(expect.arrayContaining(['rating:1', 'rating:5', 'rating:1..5']));
    expect(result.more).toBeNull();
    expect(getJson).not.toHaveBeenCalled();
  });

  it('should ask the server for a text with accents and sort the persons first', async () => {
    serverItems = [
      {value: 'Éclair', type: SearchQueryTypes.keyword},
      {value: 'Étienne', type: SearchQueryTypes.person},
      {value: 'Rue Étienne Marcel', type: SearchQueryTypes.position},
    ];
    const result = await service.autoComplete({current: 'É', prev: ''});
    expect(result.more).not.toBeNull();
    expect(getJson).toHaveBeenCalledWith('/autocomplete/' + encodeURIComponent('É'), {});

    const items = await result.more!;
    // those that start with the text first, persons first among them; a later word that starts with it after them
    expect(values(items)).toEqual(['Étienne', 'Éclair', 'Rue Étienne Marcel']);
    expect(hints(items)).toEqual(['person:"Étienne"', 'keyword:"Éclair"', 'position:"Rue Étienne Marcel"']);
  });

  it('should ask the server for the type of the typed keyword', async () => {
    serverItems = [{value: 'Éclair', type: SearchQueryTypes.keyword}];
    const result = await service.autoComplete({current: 'keyword:"Écl', prev: ''});
    expect(getJson).toHaveBeenCalledWith('/autocomplete/' + encodeURIComponent('Écl'), {type: SearchQueryTypes.keyword});
    expect(hints(await result.more!)).toEqual(['keyword:"Éclair"']);
  });

  it('should keep the distance in the hint of a place', async () => {
    serverItems = [{value: 'Orléans', type: SearchQueryTypes.position}];
    const result = await service.autoComplete({current: '5-km-from:Orlé', prev: ''});
    expect(getJson).toHaveBeenCalledWith('/autocomplete/' + encodeURIComponent('Orlé'), {type: SearchQueryTypes.distance});
    expect(hints(await result.more!)).toContain('5-km-from:"Orléans"');
  });

  it('should answer from the cache without asking the server again', async () => {
    serverItems = [{value: 'Étienne', type: SearchQueryTypes.person}];
    await (await service.autoComplete({current: 'Ét', prev: ''})).more;
    expect(cache.getAutoComplete('Ét', null)).toEqual(serverItems);

    const result = await service.autoComplete({current: 'Ét', prev: ''});
    expect(result.more).toBeNull();
    expect(hints(result.items)).toEqual(['person:"Étienne"']);
    expect(getJson).toHaveBeenCalledTimes(1);
  });

  describe('extension event', () => {
    type Input = [ExtensionAutoCompleteInput];
    type Output = RenderableAutoCompleteItem[];
    const event = extensionClientEvents.search.autoComplete as ExtensionEvent<Input, Output>;
    const similar: RenderableAutoCompleteItem = {value: 'similar:(', queryHint: 'similar:(', notSearchable: true};

    it('should show the items an extension adds, also next to the ones of the server', async () => {
      const after: IExtensionAfterEventHandler<Input, Output> = async ({input: [text], output}) =>
        similar.value.startsWith(text.current) ? [...output, similar] : output;
      event.after(after);
      onTestFinished(() => event.offAfter(after)); // one set of events for the whole page
      serverItems = [{value: 'Simon', type: SearchQueryTypes.person}];

      const result = await service.autoComplete({current: 'si', prev: ''});
      expect(result.items).toEqual([similar]);
      expect(values(await result.more!)).toEqual(['Simon', 'similar:(']);
      expect((await service.autoComplete({current: 'rating:', prev: ''})).items).not.toContainEqual(similar);
    });

    it('should let an extension answer instead of the app', async () => {
      const before: IExtensionBeforeEventHandler<Input, Output> = async (_, e) => {
        e.stopPropagation = true;
        return [similar];
      };
      event.before(before);
      onTestFinished(() => event.offBefore(before));
      expect((await service.autoComplete({current: 'rating:', prev: ''})).items).toEqual([similar]);
    });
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
});
