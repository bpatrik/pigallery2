import {expect} from 'chai';
import {TestHelper} from '../../../../../TestHelper';
import {ExtensionSearchKeywords} from '../../../../../../src/backend/model/extension/events/ExtensionSearchKeywords';
import {
  ExtensionSearch,
  MediaPathsSearch,
  SearchQueryDTO,
  SearchQueryTypes
} from '../../../../../../src/common/entities/SearchQueryDTO';
import {Logger} from '../../../../../../src/backend/Logger';

describe('ExtensionSearchKeywords', () => {
  before(TestHelper.resetConfig);

  const similar: ExtensionSearch = {type: SearchQueryTypes.extension, keyword: 'similar', value: 'red car'};
  const nothing = {type: SearchQueryTypes.media_ids, ids: []};
  let keywords: ExtensionSearchKeywords;
  let calls: string[];
  let fail: boolean;
  const convert = (value: string): SearchQueryDTO => {
    calls.push(value);
    if (fail) {
      throw new Error('model missing');
    }
    return {type: SearchQueryTypes.media_paths, paths: [value + '.jpg']} as MediaPathsSearch;
  };
  const realNow = Date.now;
  const origWarn = Logger.warn;

  beforeEach(() => {
    keywords = new ExtensionSearchKeywords();
    keywords.add('similar', convert);
    calls = [];
    fail = false;
    Logger.warn = (): void => undefined;
  });

  afterEach(() => {
    Date.now = realNow;
    Logger.warn = origWarn;
  });

  it('should convert a projection once for many requests, then again after a while', async () => {
    const first = await keywords.convertProjection(similar);
    expect(first).to.deep.equal({type: SearchQueryTypes.media_paths, paths: ['red car.jpg']});
    // the same object, so its projection key is computed once
    expect(await keywords.convertProjection({...similar})).to.equal(first);
    expect(calls).to.deep.equal(['red car']);

    const now = realNow();
    Date.now = (): number => now + ExtensionSearchKeywords.PROJECTION_TTL + 1;
    const again = await keywords.convertProjection(similar);
    expect(again).to.deep.equal(first);
    expect(again).to.not.equal(first);
    expect(calls).to.deep.equal(['red car', 'red car']);
  });

  it('should fail closed, and not call a failing extension on every request', async () => {
    fail = true;
    expect(await keywords.convertProjection(similar)).to.deep.equal(nothing);
    expect(await keywords.convertProjection(similar)).to.deep.equal(nothing);
    expect(calls).to.have.lengthOf(1);
    // a negated term (block list) fails closed too
    expect(await keywords.convertProjection({...similar, negate: true} as ExtensionSearch)).to.deep.equal(nothing);
  });

  it('should forget the converted projections when an extension comes or goes', async () => {
    await keywords.convertProjection(similar);
    keywords.remove('similar', convert);
    expect(await keywords.convertProjection(similar)).to.deep.equal(nothing);
    keywords.add('similar', convert);
    expect(await keywords.convertProjection(similar)).to.deep.equal({type: SearchQueryTypes.media_paths, paths: ['red car.jpg']});
  });

  it('should leave projections without extension terms alone', async () => {
    const q = {type: SearchQueryTypes.keyword, value: 'x'} as SearchQueryDTO;
    expect(await keywords.convertProjection(q)).to.equal(q);
    expect(await keywords.convertProjection(null)).to.equal(null);
    expect(calls).to.deep.equal([]);
  });
});
