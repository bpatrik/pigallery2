import {expect} from 'chai';
import {
  ANDSearchQuery,
  DatePatternFrequency,
  DatePatternSearch,
  DirectorySearch,
  MediaTypeSearch,
  ORSearchQuery,
  SearchListQuery,
  SearchQueryDTO,
  SearchQueryTypes,
  SomeOfSearchQuery,
  TextSearch,
  TextSearchQueryMatchTypes,
  TextSearchQueryTypes,
} from '../../../src/common/entities/SearchQueryDTO';
import {SearchQueryUtils} from '../../../src/common/SearchQueryUtils';
import {SearchQueryParser} from '../../../src/common/SearchQueryParser';
import {Utils} from '../../../src/common/Utils';

const eq = (a: SearchQueryDTO, b: SearchQueryDTO) => {
  const sa = SearchQueryUtils.stringifyForComparison(a);
  const sb = SearchQueryUtils.stringifyForComparison(b);
  expect(sa).to.equal(sb, 'should be equal');
};

describe('SearchQueryDTOUtils.sortQuery', () => {
  describe('AND and OR ordering', () => {
    it('should treat (A AND B) equal to (B AND A)', () => {
      const A: TextSearch = {type: SearchQueryTypes.keyword, value: 'alpha'};
      const B: TextSearch = {type: SearchQueryTypes.person, value: 'bob'};
      const q1: ANDSearchQuery = {type: SearchQueryTypes.AND, list: [A, B]};
      const q2: ANDSearchQuery = {type: SearchQueryTypes.AND, list: [B, A]};

      eq(q1, q2);

      const s = SearchQueryUtils.sortQuery(q2) as ANDSearchQuery;
      expect((s.list[0] as TextSearch).value).to.equal('alpha');
      expect((s.list[1] as TextSearch).value).to.equal('bob');
    });

    it('should treat (A OR B) equal to (B OR A)', () => {
      const A: TextSearch = {type: SearchQueryTypes.caption, value: 'summer'};
      const B: TextSearch = {type: SearchQueryTypes.directory, value: 'holidays'};
      const q1: ORSearchQuery = {type: SearchQueryTypes.OR, list: [A, B]};
      const q2: ORSearchQuery = {type: SearchQueryTypes.OR, list: [B, A]};

      eq(q1, q2);

      const s = SearchQueryUtils.sortQuery(q1) as ORSearchQuery;
      expect(s.list.map((c) => (c as TextSearch).value)).to.deep.equal(['summer', 'holidays']);
    });
  });

  describe('SOME_OF ordering and min preservation', () => {
    it('should keep min and ignore list order; also preserve negate flags', () => {
      const x1: TextSearch = {type: SearchQueryTypes.keyword, value: 'x'};
      const x2: TextSearch = {type: SearchQueryTypes.person, value: 'y', negate: true};
      const x3: TextSearch = {type: SearchQueryTypes.directory, value: 'z'};

      const q1: SomeOfSearchQuery = {
        type: SearchQueryTypes.SOME_OF,
        min: 2,
        list: [x2, x3, x1],
      };
      const q2: SomeOfSearchQuery = {
        type: SearchQueryTypes.SOME_OF,
        min: 2,
        list: [x1, x2, x3],
      };

      eq(q1, q2);

      const s = SearchQueryUtils.sortQuery(q1) as SomeOfSearchQuery;
      expect(s.min).to.equal(2);
      expect(s.list).to.have.length(3);
      // Ensure all children are present with the same negate flags
      const serializedChildren = s.list.map((c) => SearchQueryUtils.stringifyForComparison(c));
      const expected = [x1, x2, x3].map((c) => SearchQueryUtils.stringifyForComparison(c));
      expect(serializedChildren.sort()).to.deep.equal(expected.sort());

      // Negate flag stayed on the same semantic child (person:y)
      const hasNegPersonY = s.list.some((c) => (c as TextSearch).type === SearchQueryTypes.person && (c as TextSearch).value === 'y' && !!(c as TextSearch).negate);
      expect(hasNegPersonY).to.equal(true);
    });
  });

  describe('Property order canonicalization', () => {
    it('should treat leaf objects with different key orders as equal (TextSearch)', () => {
      // Note: object literal property order differs
      const a1: TextSearch = {type: SearchQueryTypes.directory, value: 'a', matchType: TextSearchQueryMatchTypes.exact_match};
      const a2: any = {value: 'a', matchType: TextSearchQueryMatchTypes.exact_match, type: SearchQueryTypes.directory};

      eq(a1, a2);
    });

    it('should canonicalize nested object keys (DistanceSearch.from and GPSData)', () => {
      const q1: SearchQueryDTO = {
        type: SearchQueryTypes.distance,
        distance: 5,
        from: {
          GPSData: {longitude: 10.123456, latitude: 20.654321},
          value: 'loc',
        },
      } as any;
      const q2: SearchQueryDTO = {
        type: SearchQueryTypes.distance,
        from: {
          value: 'loc',
          GPSData: {latitude: 20.654321, longitude: 10.123456},
        },
        distance: 5,
      } as any;

      eq(q1, q2);

      // Ensure values are preserved after sort
      const s = SearchQueryUtils.sortQuery(q1) as any;
      expect(s.distance).to.equal(5);
      expect(s.from.GPSData.latitude).to.equal(20.654321);
      expect(s.from.GPSData.longitude).to.equal(10.123456);
    });

    it('should ignore undefined vs missing optional properties', () => {
      const a1: TextSearch = {type: SearchQueryTypes.file_name, value: 'IMG_1234', matchType: undefined as any};
      const a2: TextSearch = {type: SearchQueryTypes.file_name, value: 'IMG_1234'};
      eq(a1, a2);
    });
  });

  describe('Nested combinations', () => {
    it('should canonicalize nested AND/OR combinations consistently', () => {
      const A: TextSearch = {type: SearchQueryTypes.keyword, value: 'a'};
      const B: TextSearch = {type: SearchQueryTypes.caption, value: 'b'};

      const q1: ANDSearchQuery = {
        type: SearchQueryTypes.AND,
        list: [
          {type: SearchQueryTypes.OR, list: [A, B]} as ORSearchQuery,
          A,
        ],
      };
      const q2: ANDSearchQuery = {
        type: SearchQueryTypes.AND,
        list: [
          A,
          {type: SearchQueryTypes.OR, list: [B, A]} as ORSearchQuery,
        ],
      };

      eq(q1, q2);
    });
  });
});


// Added tests to cover validateSearchQuery behavior with negate:false
// The validation should not fail merely because a negate:false property exists, even deeply nested.

describe('SearchQueryDTOUtils.validateSearchQuery', () => {
  const assertValid = (q: SearchQueryDTO) => {
    expect(() => SearchQueryUtils.validateSearchQuery(q, 'SearchQuery')).to.not.throw();
  };

  it('should validate a top-level leaf with mathtype exact_match', () => {
    const q: TextSearch = {type: SearchQueryTypes.person, value: 'alice', matchType: TextSearchQueryMatchTypes.exact_match};
    assertValid(q);
  });

  it('should validate a top-level leaf with mathtype like', () => {
    const q: TextSearch = {type: SearchQueryTypes.person, value: 'alice', matchType: TextSearchQueryMatchTypes.like};
    assertValid(q);
  });

  it('should validate a top-level leaf with mathtype like and spaces', () => {
    const q: TextSearch = {type: SearchQueryTypes.person, value: 'alice doe', matchType: TextSearchQueryMatchTypes.like};
    assertValid(q);
  });

  it('should validate a top-level leaf with negate:false', () => {
    const q: TextSearch = {type: SearchQueryTypes.person, value: 'alice', negate: false};
    assertValid(q);
  });

  it('should validate an AND with a child having negate:false', () => {
    const q: ANDSearchQuery = {
      type: SearchQueryTypes.AND,
      list: [
        {type: SearchQueryTypes.person, value: 'bob', negate: false} as TextSearch,
        {type: SearchQueryTypes.keyword, value: 'k'} as TextSearch,
      ],
    };
    assertValid(q);
  });

  it('should validate nested OR inside AND where a grandchild has negate:false', () => {
    const q: ANDSearchQuery = {
      type: SearchQueryTypes.AND,
      list: [
        {
          type: SearchQueryTypes.OR,
          list: [
            {type: SearchQueryTypes.directory, value: '/a', negate: false} as TextSearch,
            {type: SearchQueryTypes.caption, value: 'c'} as TextSearch,
          ],
        } as ORSearchQuery,
        {type: SearchQueryTypes.file_name, value: 'IMG'} as TextSearch,
      ],
    };
    assertValid(q);
  });

  it('should validate SOME_OF with negate:false child and min set', () => {
    const q: SomeOfSearchQuery = {
      type: SearchQueryTypes.SOME_OF,
      min: 1,
      list: [
        {type: SearchQueryTypes.keyword, value: 'x', negate: false} as TextSearch,
        {type: SearchQueryTypes.person, value: 'y'} as TextSearch,
      ],
    };
    assertValid(q);
  });

  it('should refuse an empty group', () => {
    const cat = {type: SearchQueryTypes.keyword, value: 'cat'} as TextSearch;
    const empty = {type: SearchQueryTypes.any_text, value: ''} as TextSearch;
    assertValid(empty); // no search at all
    for (const type of [SearchQueryTypes.AND, SearchQueryTypes.OR, SearchQueryTypes.SOME_OF]) {
      for (const list of [[], [cat, empty], [cat, cat, {type, list: []} as SearchListQuery]]) {
        expect(() => SearchQueryUtils.validateSearchQuery({type, list} as SearchListQuery, 'Album'), JSON.stringify({type, list}))
          .to.throw('Album is not valid. It has an empty group');
      }
    }
  });
});

describe('SearchQueryDTOUtils.removeEmptyGroups', () => {
  const parser = new SearchQueryParser();
  const clean = (text: string): SearchQueryDTO => SearchQueryUtils.removeEmptyGroups(parser.parse(text));

  it('should remove the empty brackets', () => {
    for (const [text, expected] of [
      ['abba or ()', 'abba'],
      ['() or abba', 'abba'],
      ['abba and ()', 'abba'],
      ['abba ()', 'abba'],
      ['abba or ', 'abba'],
      ['abba or (() and ())', 'abba'],
      ['abba or () or keyword:Őz', 'abba or keyword:Őz'],
      ['abba and (cat or ())', 'abba and cat'],
      ['abba and ((cat and dog) or ())', 'abba and cat and dog'],
      ['some-of:(abba () cat)', 'some-of:(abba cat)'],
      ['2-of:(abba cat dog (() or ()))', '2-of:(abba cat dog)'],
      ['()', ''],
      ['() or ()', ''],
      ['some-of:()', '']
    ]) {
      const query = clean(text);
      expect(query, text).to.deep.equal(parser.parse(expected));
      expect(() => SearchQueryUtils.validateSearchQuery(query), text).to.not.throw();
    }
  });

  it('should keep a query without empty brackets', () => {
    for (const text of ['', 'abba', '(a or b) and (c or d)', '(a and b) and c', '2-of:(a b (c and d))', 'keyword:(big boom) or rating>=3']) {
      expect(clean(text), text).to.deep.equal(parser.parse(text));
    }
  });

  it('should not change its parameter', () => {
    const query = parser.parse('abba or (cat and ())');
    const before = Utils.clone(query);
    SearchQueryUtils.removeEmptyGroups(query);
    expect(query).to.deep.equal(before);
  });
});


describe('SearchQueryDTOUtils.urlify', () => {
  const assertValid = (q: SearchQueryDTO) => {
    expect(SearchQueryUtils.urlify(q).length).to.be.lessThan(JSON.stringify(SearchQueryUtils.stripDefault(q)).length);
    expect(SearchQueryUtils.parseURLifiedQuery(SearchQueryUtils.urlify(q))).to.deep.equal(SearchQueryUtils.stripDefault(q));
  };

  it('should validate a top-level leaf with negate:false', () => {
    const q: TextSearch = {type: SearchQueryTypes.person, value: 'alice', negate: false};
    assertValid(q);
    expect(SearchQueryUtils.urlify(q)).to.equal('{"t":105,"v":"alice"}');
  });

  it('should validate an AND with a child having negate:false', () => {
    const q: ANDSearchQuery = {
      type: SearchQueryTypes.AND,
      list: [
        {type: SearchQueryTypes.person, value: 'bob', negate: false} as TextSearch,
        {type: SearchQueryTypes.keyword, value: 'k'} as TextSearch,
      ],
    };
    assertValid(q);
    expect(SearchQueryUtils.urlify(q)).to.equal('{"t":1,"l":[{"t":105,"v":"bob"},{"t":104,"v":"k"}]}');
  });

  it('should shorten a media type search', () => {
    const q: MediaTypeSearch = {type: SearchQueryTypes.media_type, mediaType: 'video'};
    assertValid(q);
    expect(SearchQueryUtils.urlify(q)).to.equal('{"t":52,"ty":"video"}');
    expect(SearchQueryUtils.parseURLifiedQuery(SearchQueryUtils.urlify(q))).to.deep.equal(q);
  });

  it('should refuse an unknown media type', () => {
    const q = {type: SearchQueryTypes.media_type, mediaType: 'audio'} as unknown as MediaTypeSearch;
    expect(() => SearchQueryUtils.validateSearchQuery(q)).to.throw('not valid');
  });

  it('should use shortened JSON for complex/ambiguous queries if necessary', () => {
    // A query that might be hard for the parser to perfectly round-trip if it has weird text
    const q: TextSearch = {type: SearchQueryTypes.any_text, value: 'after:2020', negate: false};
    // The parser might see "after:2020" and think it's a FromDateSearch if not careful.
    // Actually our parser handles quotes/brackets.
    assertValid(q);
  });

  it('should shorten keys in JSON', () => {
    const q: SearchQueryDTO = {
      type: SearchQueryTypes.distance,
      distance: 10,
      from: {
        value: 'Budapest',
        GPSData: {
          latitude: 47,
          longitude: 19
        }
      }
    } as any;
    // distance is handled by parser: "10-km-from:Budapest" or similar
    // If it used JSON, it should be shorter.
    assertValid(q);
  });

  it('should handle relative time query', () => {
    const q: DatePatternSearch = {
      type: SearchQueryTypes.date_pattern,
      daysLength: 3,
      negate: true,
      frequency: DatePatternFrequency.every_year
    };
    assertValid(q);
  });

  it('should handle complex queries', () => {
    const q: ANDSearchQuery = {
      type: SearchQueryTypes.AND,
      list: [
        {
          type: SearchQueryTypes.any_text,
          value: '0.1-km-from:(8004 Dienerstrasse 7)'
        } as TextSearch,
        {
          type: SearchQueryTypes.person,
          value: 'Szendrei Alma',
          matchType: TextSearchQueryMatchTypes.exact_match
        } as TextSearch
      ]
    };
    assertValid(q);
  });
});

describe('SearchQueryDTOUtils.validateDirectoryList', () => {
  const dq = (value: string, matchType?: TextSearchQueryMatchTypes, negate?: boolean): DirectorySearch =>
    ({type: SearchQueryTypes.directory, value, matchType, negate});

  it('should accept empty and valid lists', () => {
    expect(() => SearchQueryUtils.validateDirectoryList(null)).to.not.throw();
    expect(() => SearchQueryUtils.validateDirectoryList([])).to.not.throw();
    expect(() => SearchQueryUtils.validateDirectoryList([
      dq('/photos'),
      dq('/photos/*', TextSearchQueryMatchTypes.globMatch, true),
      dq('photos', TextSearchQueryMatchTypes.like, false)
    ])).to.not.throw();
  });

  it('should reject invalid lists', () => {
    const invalid: any[] = [
      dq('photos'), // not an array
      [{type: SearchQueryTypes.keyword, value: 'photos'}],
      [{value: 'photos'}],
      [dq('')],
      [dq('   ')],
      [null],
      [{type: SearchQueryTypes.directory, value: 'photos', matchType: 999}],
      [{type: SearchQueryTypes.directory, value: 'photos', negate: 'true'}]
    ];
    for (const list of invalid) {
      expect(() => SearchQueryUtils.validateDirectoryList(list), JSON.stringify(list)).to.throw();
    }
  });
});

describe('SearchQueryDTOUtils.directoryListToQuery', () => {
  it('should return null for empty list', () => {
    expect(SearchQueryUtils.directoryListToQuery(null!)).to.be.null;
    expect(SearchQueryUtils.directoryListToQuery([])).to.be.null;
  });

  it('should return the directory search for a single entry', () => {
    expect(SearchQueryUtils.directoryListToQuery([{type: SearchQueryTypes.directory, value: '/photos'}])).to.deep.equal({
      type: SearchQueryTypes.directory,
      value: 'photos'
    } as TextSearch);
  });

  it('should convert multiple entries to an OR query and keep negate and match type', () => {
    expect(SearchQueryUtils.directoryListToQuery([
      {type: SearchQueryTypes.directory, value: '/photos', negate: false},
      {type: SearchQueryTypes.directory, value: '/photos/*', matchType: TextSearchQueryMatchTypes.globMatch, negate: true}
    ])).to.deep.equal({
      type: SearchQueryTypes.OR,
      list: [
        {type: SearchQueryTypes.directory, value: 'photos'} as TextSearch,
        {type: SearchQueryTypes.directory, value: './photos/*', matchType: TextSearchQueryMatchTypes.globMatch, negate: true} as TextSearch
      ]
    } as ORSearchQuery);
  });

  it('should mark exact and glob searches as full paths', () => {
    const {exact_match, globMatch, like} = TextSearchQueryMatchTypes;
    const convert = (value: string, matchType: TextSearchQueryMatchTypes) =>
      (SearchQueryUtils.directoryListToQuery([{type: SearchQueryTypes.directory, value, matchType}]) as TextSearch).value;
    expect(convert('trip', exact_match)).to.equal('./trip');
    expect(convert('trip/*', globMatch)).to.equal('./trip/*');
    // like matches anywhere in the path
    expect(convert('trip', like)).to.equal('trip');
  });

  it('should throw on invalid list', () => {
    expect(() => SearchQueryUtils.directoryListToQuery([{type: SearchQueryTypes.directory, value: ''}])).to.throw();
  });
});

describe('SearchQueryDTOUtils.matchDirectorySearch', () => {
  const match = (dirPath: string, value: string, matchType?: TextSearchQueryMatchTypes, negate?: boolean) =>
    SearchQueryUtils.matchDirectorySearch(dirPath, {type: SearchQueryTypes.directory, value, matchType, negate});

  it('should match exact directory', () => {
    expect(match('photos/public', '/photos/public', TextSearchQueryMatchTypes.exact_match)).to.be.true;
    expect(match('/photos/public/', 'photos/public', TextSearchQueryMatchTypes.exact_match)).to.be.true;
    expect(match('photos/public/sub', 'photos/public', TextSearchQueryMatchTypes.exact_match)).to.be.false;
    expect(match('photos/publicity', 'photos/public', TextSearchQueryMatchTypes.exact_match)).to.be.false;
  });

  describe('backslash', () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    const setPlatform = (value: string): void => {
      Object.defineProperty(process, 'platform', {...platform, value});
    };
    const {exact_match, globMatch} = TextSearchQueryMatchTypes;

    afterEach(() => {
      Object.defineProperty(process, 'platform', platform);
    });

    it('should separate folders on Windows', () => {
      setPlatform('win32');
      expect(match('photos\\public', 'photos/public', exact_match)).to.be.true;
      expect(match('photos/public', 'photos\\public', exact_match)).to.be.true;
      expect(match('photos\\public', 'photos/*', globMatch)).to.be.true;
      expect(match('\\', '/', exact_match)).to.be.true;
    });

    it('should be a normal character of a folder name elsewhere', () => {
      setPlatform('linux');
      expect(match('photos\\public', 'photos\\public', exact_match)).to.be.true;
      expect(match('photos\\public', 'photos/public', exact_match)).to.be.false;
      expect(match('photos/public', 'photos\\public', exact_match)).to.be.false;
      expect(match('photos\\public', 'photos/*', globMatch)).to.be.false;
      expect(match('\\', '/', exact_match)).to.be.false;
    });
  });

  it('should match root', () => {
    for (const root of ['', '.', '/', './']) {
      expect(match(root, '/', TextSearchQueryMatchTypes.exact_match), root).to.be.true;
      expect(match(root, '.', TextSearchQueryMatchTypes.exact_match), root).to.be.true;
    }
    expect(match('photos', '/', TextSearchQueryMatchTypes.exact_match)).to.be.false;
  });

  it('should match like as contains, by default', () => {
    expect(match('photos/holidays/2024', 'holidays')).to.be.true;
    expect(match('photos/holidays/2024', 'holidays', TextSearchQueryMatchTypes.like)).to.be.true;
    expect(match('photos/family/2024', 'holidays')).to.be.false;
  });

  it('should match glob on the whole path', () => {
    const glob = TextSearchQueryMatchTypes.globMatch;
    expect(match('photos/public/sub', '/photos/public/*', glob)).to.be.true;
    expect(match('photos/public/sub/deep', '/photos/public/*', glob)).to.be.true;
    expect(match('photos/other/sub', '/photos/public/*', glob)).to.be.false;
    expect(match('photos/publicity', '/photos/public/*', glob)).to.be.false;
    expect(match('photos/path1', 'photos/path?', glob)).to.be.true;
    expect(match('photos/path12', 'photos/path?', glob)).to.be.false;
    expect(match('any/path', '*', glob)).to.be.true;
    expect(match('any/path', '/*', glob)).to.be.true;
  });

  it('should match the directory itself with a trailing /*', () => {
    const glob = TextSearchQueryMatchTypes.globMatch;
    expect(match('photos/public', '/photos/public/*', glob)).to.be.true;
    expect(match('photos/public', '/photos/public/*', glob, true)).to.be.false;
    // only below
    expect(match('photos/public', '/photos/public/?*', glob)).to.be.false;
    expect(match('photos/public/sub', '/photos/public/?*', glob)).to.be.true;
    // root and below
    expect(match('', '/*', glob)).to.be.true;
  });

  it('should not treat regexp characters specially', () => {
    const glob = TextSearchQueryMatchTypes.globMatch;
    expect(match('photos/a.b', 'photos/a.b', glob)).to.be.true;
    expect(match('photos/axb', 'photos/a.b', glob)).to.be.false;
    expect(match('photos/(2024)', 'photos/(2024)*', glob)).to.be.true;
  });

  it('should be case-insensitive', () => {
    expect(match('Photos/Public', 'photos/public', TextSearchQueryMatchTypes.exact_match)).to.be.true;
  });

  // like the SQL search on MySQL, and on SQLite with accentInsensitiveSearch
  it('should ignore accents if asked', () => {
    const exact = TextSearchQueryMatchTypes.exact_match;
    const glob = TextSearchQueryMatchTypes.globMatch;
    const dq = (value: string, matchType?: TextSearchQueryMatchTypes): DirectorySearch =>
      ({type: SearchQueryTypes.directory, value, matchType});
    expect(match('photos/Fête', 'fete')).to.be.false;
    expect(SearchQueryUtils.matchDirectorySearch('photos/Fête', dq('fete'), true)).to.be.true;
    expect(SearchQueryUtils.matchDirectorySearch('photos/fete', dq('PHOTOS/FÊTE', exact), true)).to.be.true;
    expect(SearchQueryUtils.matchDirectorySearch('Jánosi út/sub', dq('janosi ut/*', glob), true)).to.be.true;
    expect(SearchQueryUtils.matchDirectorySearch('photos/fate', dq('fête'), true)).to.be.false;
    expect(SearchQueryUtils.matchDirectoryList('photos/Fête', [dq('fete')], true)).to.be.true;
    expect(SearchQueryUtils.getDirectorySearchAnchor(dq('Fête/Été/*', glob), true)).to.deep.equal(['fete', 'ete']);
    expect(SearchQueryUtils.isDirectoryAnchoredParent('fete', [dq('Fête/sub', exact)])).to.be.false;
    expect(SearchQueryUtils.isDirectoryAnchoredParent('fete', [dq('Fête/sub', exact)], true)).to.be.true;
  });

  // like the SQL search: the parser collapses double spaces, they are usually a typo (#1309)
  it('should collapse runs of spaces', () => {
    expect(match('photos/summer  trip   2024', 'photos/summer trip 2024', TextSearchQueryMatchTypes.exact_match)).to.be.true;
    expect(match('photos/summer trip 2024', 'photos/summer  trip 2024', TextSearchQueryMatchTypes.exact_match)).to.be.true;
    expect(match('photos/summer  trip/sub', 'summer trip')).to.be.true;
    expect(match('photos/summer  trip/sub', 'photos/summer trip/*', TextSearchQueryMatchTypes.globMatch)).to.be.true;
    expect(match('photos/summertrip', 'photos/summer trip', TextSearchQueryMatchTypes.exact_match)).to.be.false;
    expect(SearchQueryUtils.isDirectoryAnchoredParent('photos/summer  trip',
      [{type: SearchQueryTypes.directory, value: 'photos/summer trip/sub', matchType: TextSearchQueryMatchTypes.exact_match}]))
      .to.be.true;
  });

  it('should negate', () => {
    expect(match('photos/public', 'photos/public', TextSearchQueryMatchTypes.exact_match, true)).to.be.false;
    expect(match('photos/other', 'photos/public', TextSearchQueryMatchTypes.exact_match, true)).to.be.true;
  });
});

describe('SearchQueryDTOUtils.matchDirectoryList', () => {
  it('should match any entry of a list', () => {
    const list: DirectorySearch[] = [
      {type: SearchQueryTypes.directory, value: 'a', matchType: TextSearchQueryMatchTypes.exact_match},
      {type: SearchQueryTypes.directory, value: 'b', matchType: TextSearchQueryMatchTypes.exact_match}
    ];
    expect(SearchQueryUtils.matchDirectoryList('a', list)).to.be.true;
    expect(SearchQueryUtils.matchDirectoryList('b', list)).to.be.true;
    expect(SearchQueryUtils.matchDirectoryList('c', list)).to.be.false;
    expect(SearchQueryUtils.matchDirectoryList('c', [])).to.be.false;
  });
});

const anchorDq = (value: string, matchType?: TextSearchQueryMatchTypes, negate?: boolean): DirectorySearch =>
  ({type: SearchQueryTypes.directory, value, matchType, negate});

describe('SearchQueryDTOUtils.getDirectorySearchAnchor', () => {
  const dq = anchorDq;
  const glob = TextSearchQueryMatchTypes.globMatch;
  const exact = TextSearchQueryMatchTypes.exact_match;

  it('should return the fixed starting segments', () => {
    expect(SearchQueryUtils.getDirectorySearchAnchor(dq('/a/b', exact))).to.deep.equal(['a', 'b']);
    expect(SearchQueryUtils.getDirectorySearchAnchor(dq('/a/b/*', glob))).to.deep.equal(['a', 'b']);
    expect(SearchQueryUtils.getDirectorySearchAnchor(dq('/a/b*', glob))).to.deep.equal(['a']);
    expect(SearchQueryUtils.getDirectorySearchAnchor(dq('*/b', glob))).to.deep.equal([]);
    expect(SearchQueryUtils.getDirectorySearchAnchor(dq('a'))).to.be.null; // like
    expect(SearchQueryUtils.getDirectorySearchAnchor(dq('a', exact, true))).to.be.null;
  });
});

describe('SearchQueryDTOUtils.isDirectorySearchAnchored', () => {
  const dq = anchorDq;
  const glob = TextSearchQueryMatchTypes.globMatch;
  const exact = TextSearchQueryMatchTypes.exact_match;

  it('should tell if all matches are known from the path', () => {
    expect(SearchQueryUtils.isDirectorySearchAnchored(dq('/a/b', exact))).to.be.true;
    expect(SearchQueryUtils.isDirectorySearchAnchored(dq('/a/b/*', glob))).to.be.true;
    expect(SearchQueryUtils.isDirectorySearchAnchored(dq('/*', glob))).to.be.true;
    expect(SearchQueryUtils.isDirectorySearchAnchored(dq('/a/b*', glob))).to.be.false;
    expect(SearchQueryUtils.isDirectorySearchAnchored(dq('*/b', glob))).to.be.false;
    expect(SearchQueryUtils.isDirectorySearchAnchored(dq('a'))).to.be.false;
    expect(SearchQueryUtils.isDirectorySearchAnchored(dq('a', exact, true))).to.be.false;
  });
});

describe('SearchQueryDTOUtils.isDirectoryAnchoredParent', () => {
  const dq = anchorDq;
  const glob = TextSearchQueryMatchTypes.globMatch;
  const exact = TextSearchQueryMatchTypes.exact_match;

  it('should find the parents from the path', () => {
    const list = [dq('/a/b/c', exact), dq('/x/y/*', glob)];
    for (const p of ['', '/', 'a', 'a/b', 'x', 'x/y', 'X/Y']) {
      expect(SearchQueryUtils.isDirectoryAnchoredParent(p, list), p).to.be.true;
    }
    for (const p of ['a/b/c', 'a/b/c/d', 'a/c', 'b', 'x/y/z', 'xx']) {
      expect(SearchQueryUtils.isDirectoryAnchoredParent(p, list), p).to.be.false;
    }
    expect(SearchQueryUtils.isDirectoryAnchoredParent('a', [dq('a', TextSearchQueryMatchTypes.like)])).to.be.false;
  });
});

describe('SearchQueryDTOUtils.parseURLifiedQuery', () => {

  it('should return null for an empty query', () => {
    expect(SearchQueryUtils.parseURLifiedQuery('')).to.be.null;
    expect(SearchQueryUtils.parseURLifiedQuery(undefined!)).to.be.null;
  });

  it('should parse an urlified query', () => {
    expect(SearchQueryUtils.parseURLifiedQuery('{"t":105,"v":"alice"}'))
      .to.deep.equal({type: SearchQueryTypes.person, value: 'alice'});
  });

  it('should search for a plain text url as any text', () => {
    for (const text of ['squirrel', 'árvíztűrő tükörfúrógép', '{"t":105', '2015', 'true', 'null', '[1,2]', '"quoted"']) {
      expect(SearchQueryUtils.parseURLifiedQuery(text), text)
        .to.deep.equal({type: SearchQueryTypes.any_text, value: text} as TextSearch);
    }
  });
});

describe('SearchQueryDTOUtils.urlifyExactMatch', () => {
  it('should build the exact match search of a keyword, a person and a place', () => {
    expect(SearchQueryUtils.urlifyExactMatch(SearchQueryTypes.keyword, 'Balaton nyár')).to.equal('{"t":104,"mt":1,"v":"Balaton nyár"}');
    expect(SearchQueryUtils.urlifyExactMatch(SearchQueryTypes.person, 'Árvíztűrő Tükörfúrógép')).to.equal('{"t":105,"mt":1,"v":"Árvíztűrő Tükörfúrógép"}');
    expect(SearchQueryUtils.urlifyExactMatch(SearchQueryTypes.position, 'Székesfehérvár')).to.equal('{"t":106,"mt":1,"v":"Székesfehérvár"}');
  });

  it('should be parsed back to the same query', () => {
    const query = {type: SearchQueryTypes.keyword, matchType: TextSearchQueryMatchTypes.exact_match, value: 'Pécs "belváros" (2)'} as TextSearch;
    expect(SearchQueryUtils.parseURLifiedQuery(SearchQueryUtils.urlifyExactMatch(query.type, query.value))).to.deep.equal(query);
  });
});

// #1309: a hand-edited or outdated search link
describe('SearchQueryDTOUtils.isKnownQuery', () => {
  it('should accept the queries of the search bar, also nested ones', () => {
    expect(SearchQueryUtils.isKnownQuery({type: SearchQueryTypes.keyword, value: 'Balaton'} as TextSearch)).to.equal(true);
    expect(SearchQueryUtils.isKnownQuery({type: SearchQueryTypes.date, min: 0} as SearchQueryDTO)).to.equal(true);
    expect(SearchQueryUtils.isKnownQuery({
      type: SearchQueryTypes.AND, list: [
        {type: SearchQueryTypes.person, value: 'Árvíztűrő Tükörfúrógép'} as TextSearch,
        {type: SearchQueryTypes.OR, list: [{type: SearchQueryTypes.rating, min: 3} as SearchQueryDTO]} as SearchQueryDTO
      ]
    } as SearchQueryDTO)).to.equal(true);
  });

  it('should reject a query with an unknown type, also nested', () => {
    expect(SearchQueryUtils.isKnownQuery({type: 999} as unknown as SearchQueryDTO)).to.equal(false);
    expect(SearchQueryUtils.isKnownQuery({type: SearchQueryTypes.media_paths, paths: []} as SearchQueryDTO), 'only inside the server').to.equal(false);
    expect(SearchQueryUtils.isKnownQuery({type: SearchQueryTypes.UNKNOWN_RELATION} as SearchQueryDTO)).to.equal(false);
    expect(SearchQueryUtils.isKnownQuery({} as SearchQueryDTO)).to.equal(false);
    expect(SearchQueryUtils.isKnownQuery({
      type: SearchQueryTypes.AND, list: [{type: SearchQueryTypes.keyword, value: 'x'} as TextSearch, {type: 999} as unknown as SearchQueryDTO]
    } as SearchQueryDTO)).to.equal(false);
    expect(SearchQueryUtils.isKnownQuery({type: SearchQueryTypes.OR} as SearchQueryDTO)).to.equal(false);
  });
});

describe('SearchQueryDTOUtils.negate', () => {
  it('should negate every text search (e.g. in a block list)', () => {
    for (const type of TextSearchQueryTypes) {
      const q = {type, value: 'x'} as TextSearch;
      expect(SearchQueryUtils.negate(q), SearchQueryTypes[type]).to.deep.equal({...q, negate: true});
    }
  });

  it('should negate a date pattern (e.g. in a block list)', () => {
    const q: DatePatternSearch = {type: SearchQueryTypes.date_pattern, daysLength: 0, frequency: DatePatternFrequency.every_year};
    expect(SearchQueryUtils.negate(q)).to.deep.equal({...q, negate: true});
  });

  it('should negate a media type by flipping it', () => {
    const video: MediaTypeSearch = {type: SearchQueryTypes.media_type, mediaType: 'video'};
    const photo: MediaTypeSearch = {type: SearchQueryTypes.media_type, mediaType: 'photo'};
    expect(SearchQueryUtils.negate(video)).to.deep.equal(photo);
    expect(SearchQueryUtils.negate(photo)).to.deep.equal(video);
  });

  it('should negate "some of": enough items do not match', () => {
    const someOf = (min: number | undefined, negate?: boolean): SomeOfSearchQuery => ({
      type: SearchQueryTypes.SOME_OF, min,
      list: ['a', 'b', 'c'].map(value => ({type: SearchQueryTypes.keyword, value, ...(negate && {negate})} as TextSearch))
    });
    for (const [min, negatedMin] of [[undefined, 3], [0, 3], [1, 3], [2, 2], [3, 1]]) {
      expect(SearchQueryUtils.negate(someOf(min)), 'min: ' + min).to.deep.equal(someOf(negatedMin, true));
    }
  });
});

describe('SearchQueryDTOUtils.hasRelativeDate', () => {
  it('should return true for direct date_pattern queries', () => {
    expect(SearchQueryUtils.hasRelativeDate({
      type: SearchQueryTypes.date_pattern,
      daysLength: 2,
      frequency: DatePatternFrequency.every_year
    } as DatePatternSearch)).to.equal(true);
    expect(SearchQueryUtils.hasRelativeDate({
      type: SearchQueryTypes.date_pattern,
      daysLength: 1,
      frequency: DatePatternFrequency.days_ago,
      agoNumber: 0,
      negate: true
    } as DatePatternSearch)).to.equal(true);
  });

  it('should return true when a date_pattern is nested inside list queries', () => {
    const rel: DatePatternSearch = {
      type: SearchQueryTypes.date_pattern,
      daysLength: 2,
      frequency: DatePatternFrequency.every_year
    };
    const kw: TextSearch = {type: SearchQueryTypes.keyword, value: 'holiday'};
    expect(SearchQueryUtils.hasRelativeDate({type: SearchQueryTypes.AND, list: [kw, rel]} as ANDSearchQuery)).to.equal(true);
    expect(SearchQueryUtils.hasRelativeDate({
      type: SearchQueryTypes.OR,
      list: [{type: SearchQueryTypes.SOME_OF, min: 1, list: [kw, rel]} as SomeOfSearchQuery]
    } as ORSearchQuery)).to.equal(true);
  });

  it('should return false for queries without a date_pattern and for empty inputs', () => {
    expect(SearchQueryUtils.hasRelativeDate(null)).to.equal(false);
    expect(SearchQueryUtils.hasRelativeDate(undefined)).to.equal(false);
    expect(SearchQueryUtils.hasRelativeDate({type: SearchQueryTypes.date, min: 1000, max: 2000} as SearchQueryDTO)).to.equal(false);
    expect(SearchQueryUtils.hasRelativeDate({type: SearchQueryTypes.keyword, value: 'summer'} as TextSearch)).to.equal(false);
    expect(SearchQueryUtils.hasRelativeDate({
      type: SearchQueryTypes.AND,
      list: [
        {type: SearchQueryTypes.directory, value: 'trips'} as DirectorySearch,
        {type: SearchQueryTypes.OR, list: [{type: SearchQueryTypes.person, value: 'Alice'} as TextSearch]} as ORSearchQuery
      ]
    } as ANDSearchQuery)).to.equal(false);
    expect(SearchQueryUtils.hasRelativeDate({type: SearchQueryTypes.AND, list: []} as ANDSearchQuery)).to.equal(false);
  });
});

