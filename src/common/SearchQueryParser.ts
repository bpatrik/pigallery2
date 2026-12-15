import {
  ANDSearchQuery,
  DatePatternFrequency,
  DatePatternSearch,
  DistanceSearch,
  ExtensionSearch,
  MediaIdsSearch,
  MediaPathsSearch,
  NegatableSearchQuery,
  OrientationSearch,
  ORSearchQuery,
  RangeSearch,
  SearchListQuery,
  SearchQueryDTO,
  SearchQueryTypes,
  SomeOfSearchQuery,
  TextSearch,
  TextSearchQueryMatchTypes,
  TextSearchQueryTypes,
} from './entities/SearchQueryDTO';
import {Utils} from './Utils';

export interface QueryKeywords {
  days_ago: string;
  years_ago: string;
  months_ago: string;
  weeks_ago: string;
  every_year: string;
  every_month: string;
  every_week: string;
  lastNDays: string;
  sameDay: string;
  portrait: string;
  landscape: string;
  orientation: string;
  kmFrom: string;
  resolution: string;
  rating: string;
  personCount: string;
  NSomeOf: string;
  someOf: string;
  or: string;
  and: string;
  date: string;
  any_text: string;
  caption: string;
  directory: string;
  file_name: string;
  keyword: string;
  person: string;
  position: string;
  media_ids: string;
  media_paths: string;
}

export const defaultQueryKeywords: QueryKeywords = {
  NSomeOf: 'of',
  and: 'and',
  or: 'or',

  date: 'date',

  rating: 'rating',
  personCount: 'person-count',
  resolution: 'resolution',

  kmFrom: 'km-from',
  orientation: 'orientation',
  landscape: 'landscape',
  portrait: 'portrait',


  years_ago: '%d-years-ago',
  months_ago: '%d-months-ago',
  weeks_ago: '%d-weeks-ago',
  days_ago: '%d-days-ago',
  every_year: 'every-year',
  every_month: 'every-month',
  every_week: 'every-week',
  lastNDays: 'last-%d-days',
  sameDay: 'same-day',

  any_text: 'any-text',
  keyword: 'keyword',
  caption: 'caption',
  directory: 'directory',
  file_name: 'file-name',
  person: 'person',
  position: 'position',
  someOf: 'some-of',
  media_ids: 'ids',
  media_paths: 'paths',
};

export class SearchQueryParser {
  /**
   * @param keywords the keywords of the app's own search types
   * @param extensionKeywords the search terms of the extensions (e.g. 'similar' for `similar:(red car)`)
   */
  constructor(private keywords: QueryKeywords = defaultQueryKeywords,
              private extensionKeywords: string[] = []) {
  }

  /**
   * A list as a JSON array that the parser can read back: inside the strings, the characters that the parser
   * handles on its own (quotation marks, brackets, white space, colons) are written as \u escapes.
   */
  public static stringifyList(list: (string | number)[]): string {
    return '[' + list.map(v => typeof v === 'number' ? String(v) :
      '"' + Array.from(v, c => c.charCodeAt(0) < 0x20 || /["\\()\s:]/.test(c)
        ? '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')
        : c).join('') + '"').join(',') + ']';
  }

  public static stringifyText(
    text: string,
    matchType = TextSearchQueryMatchTypes.like
  ): string {
    if (matchType === TextSearchQueryMatchTypes.exact_match) {
      return '"' + text + '"';
    }
    if (matchType === TextSearchQueryMatchTypes.globMatch) {
      if (text.indexOf(' ') !== -1) {
        return '"' + text + '"';
      }
      return text;
    }
    if (text.indexOf(' ') !== -1) {
      return '(' + text + ')';
    }
    return text;
  }

  public static stringifyDate(time?: number): string | null {
    if (!time) {
      return null;
    }
    const date = new Date(time);

    // simplify date with yeah only if its first of jan
    if (date.getMonth() === 0 && date.getDate() === 1) {
      return date.getFullYear().toString();
    }
    return this.stringifyText(date.toISOString().substring(0, 10));
  }

  public static humanToRegexpStr(str: string) {
    return str.replace(/%d/g, '\\d*');
  }

  /**
   * Returns the number of milliseconds between midnight, January 1, 1970 Universal Coordinated Time (UTC) (or GMT) and the specified date.
   * @param text
   * @private
   */
  private static parseDate(text: string): number {
    if (text.charAt(0) === '"' || text.charAt(0) === '(') {
      text = text.substring(1);
    }
    if (
      text.charAt(text.length - 1) === '"' ||
      text.charAt(text.length - 1) === ')'
    ) {
      text = text.substring(0, text.length - 1);
    }
    // it is the year only
    if (text.length === 4) {
      return Date.UTC(parseInt(text, 10), 0, 1, 0, 0, 0, 0);
    }
    let timestamp = null;
    // Parsing ISO string
    try {
      const parts = text.split('-').map((t) => parseInt(t, 10));
      if (parts && parts.length === 2) {
        timestamp = Date.UTC(parts[0], parts[1] - 1, 1, 0, 0, 0, 0); // Note: months are 0-based
      }
      if (parts && parts.length === 3) {
        timestamp = Date.UTC(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0); // Note: months are 0-based
      }
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (e) {
      // ignoring errors
    }
    // If it could not parse as ISO string, try our luck with Date.parse
    // https://stackoverflow.com/questions/2587345/why-does-date-parse-give-incorrect-results
    if (timestamp === null) {
      timestamp = Date.parse(text);
    }
    if (isNaN(timestamp) || timestamp === null) {
      throw new Error('Cannot parse date: ' + text);
    }

    return timestamp;
  }

  public parse(str: string, implicitAND = true): SearchQueryDTO {
    str = str
      .replace(/\s\s+/g, ' ') // remove double spaces
      .replace(/:\s+/g, ':')
      .trim();


    const intFromRegexp = (str: string) => {
      const numSTR = new RegExp(/\d+/).exec(str);
      if (!numSTR) {
        return 0;
      }
      return parseInt(numSTR[0], 10);
    };
    // only trim brackets that wrap the whole query, not the ones of
    // `(a or b) and (c or d)`, which belong to two different groups
    const isWrappedInBrackets = (): boolean => {
      if (str.charAt(0) !== '(' || str.charAt(str.length - 1) !== ')') {
        return false;
      }
      let depth = 0;
      let quotationMark = false;
      for (let i = 0; i < str.length - 1; ++i) {
        if (str.charAt(i) === '"') {
          quotationMark = !quotationMark;
        } else if (!quotationMark && str.charAt(i) === '(') {
          depth++;
        } else if (!quotationMark && str.charAt(i) === ')') {
          depth--;
        }
        if (depth === 0) {
          return false; // the first bracket closed before the end
        }
      }
      return true;
    };
    if (isWrappedInBrackets()) {
      str = str.slice(1, str.length - 1);
    }
    const fistSpace = (start = 0) => {
      const bracketIn = [];
      let quotationMark = false;
      for (let i = start; i < str.length; ++i) {
        if (str.charAt(i) === '"') {
          quotationMark = !quotationMark;
          continue;
        }
        if (str.charAt(i) === '(') {
          bracketIn.push(i);
          continue;
        }
        if (str.charAt(i) === ')') {
          bracketIn.pop();
          continue;
        }

        if (
          quotationMark === false &&
          bracketIn.length === 0 &&
          str.charAt(i) === ' '
        ) {
          return i;
        }
      }
      return str.length - 1;
    };

    // tokenize
    const tokenEnd = fistSpace();

    // The boolean keyword (in any case, e.g. `or` and `OR`) comes after the space at tokenEnd.
    // Only as a whole word: `orange` is not `or`. A bracket or a quotation mark also ends it.
    const isBooleanKeyword = (keyword: string): boolean => {
      const end = tokenEnd + 1 + keyword.length;
      return str.slice(tokenEnd + 1, end).toLowerCase() === keyword.toLowerCase() &&
        (end === str.length || [' ', '(', '"'].includes(str.charAt(end)));
    };

    if (tokenEnd !== str.length - 1) {
      if (isBooleanKeyword(this.keywords.and)) {
        const rest = this.parse(
          str.slice(tokenEnd + (' ' + this.keywords.and).length),
          implicitAND
        );
        return {
          type: SearchQueryTypes.AND,
          list: [
            this.parse(str.slice(0, tokenEnd), implicitAND), // trim brackets
            ...(rest.type === SearchQueryTypes.AND
              ? (rest as SearchListQuery).list
              : [rest]),
          ],
        } as ANDSearchQuery;
      } else if (isBooleanKeyword(this.keywords.or)) {
        const rest = this.parse(
          str.slice(tokenEnd + (' ' + this.keywords.or).length),
          implicitAND
        );
        return {
          type: SearchQueryTypes.OR,
          list: [
            this.parse(str.slice(0, tokenEnd), implicitAND), // trim brackets
            ...(rest.type === SearchQueryTypes.OR
              ? (rest as SearchListQuery).list
              : [rest]),
          ],
        } as ORSearchQuery;
      } else {
        // Relation cannot be detected
        const t =
          implicitAND === true
            ? SearchQueryTypes.AND
            : SearchQueryTypes.UNKNOWN_RELATION;
        const rest = this.parse(str.slice(tokenEnd), implicitAND);
        return {
          type: t,
          list: [
            this.parse(str.slice(0, tokenEnd), implicitAND), // trim brackets
            ...(rest.type === t ? (rest as SearchListQuery).list : [rest]),
          ],
        } as SearchListQuery;
      }
    }
    if (
      str.startsWith(this.keywords.someOf + ':') ||
      new RegExp('^\\d*-' + this.keywords.NSomeOf + ':').test(str)
    ) {
      const prefix = str.startsWith(this.keywords.someOf + ':')
        ? this.keywords.someOf + ':'
        : new RegExp('^\\d*-' + this.keywords.NSomeOf + ':').exec(str)![0]; // tested above
      let tmpList: SearchQueryDTO | SearchQueryDTO[] = this.parse(str.slice(prefix.length + 1, -1), false); // trim brackets

      const unfoldList = (q: SearchListQuery): SearchQueryDTO[] => {
        if (q.list) {
          if (q.type === SearchQueryTypes.UNKNOWN_RELATION) {
            return q.list.map((e) => unfoldList(e as SearchListQuery)).flat();  // flatten array
          } else {
            q.list.forEach((e) => unfoldList(e as SearchListQuery));
          }
        }
        return [q];
      };
      tmpList = unfoldList(tmpList as SearchListQuery);
      const ret = {
        type: SearchQueryTypes.SOME_OF,
        list: tmpList,
      } as SomeOfSearchQuery;
      if (new RegExp('^\\d*-' + this.keywords.NSomeOf + ':').test(str)) {
        ret.min = parseInt(new RegExp(/^\d*/).exec(str)![0], 10); // \d* always matches
      }
      return ret;
    }

    const kwStartsWith = (s: string, kw: string): boolean => {
      return s.startsWith(kw + ':') || s.startsWith(kw + '!:');
    };

    const addValueRangeParser = (matcher: string, type: SearchQueryTypes): RangeSearch | null => {


      const value =
        matcher === this.keywords.date
          ? '(\\d{4}(?:-\\d{1,2})?(?:-\\d{1,2})?)' // YYYY-MM or YYYY-MM-DD
          : '(\\d+(?:\\.\\d+)?)';         // number, also with decimals (e.g. Mpx)
      /**
       * Matching:
       * rating:4..6
       * rating:4
       * rating=4
       * rating!>3
       * rating>3
       * rating!>=3
       * rating>=3
       * rating!<3
       * rating<3
       * rating!<=3
       * rating<=3
       */
      const regex = new RegExp(
        `^${matcher}(!?[:=]|!?[<>]=?)${value}(?:\\.\\.${value})?$`
      );

      const m = str.match(regex);
      if (!m) {
        return null;
      }

      let relation = m[1];
      const rawA = m[2];
      const rawB = m[3];

      const toValue =
        matcher === this.keywords.date
          ? (v: string) => SearchQueryParser.parseDate(v)
          : (v: string) => Number(v);

      const addValue =
        matcher === this.keywords.date
          ? (v: number, a: number) => v + a * 24 * 60 * 60 * 1000
          : (v: number, a: number) => v + a;


      const a = toValue(rawA);
      const b = rawB !== undefined ? toValue(rawB) : undefined;

      let negate = false;
      if (relation.startsWith('!')) {
        negate = true;
        relation = relation.slice(1);
      }
      const base =
        relation === '='
          ? {type, min: a, max: a}
          : relation === ':'
            ? b === undefined
              ? {type, min: a, max: a}
              : {type, min: a, max: b}
            : relation === '>='
              ? {type, min: a}
              : relation === '>'
                ? {type, min: addValue(a, 1)}
                : relation === '<='
                  ? {type, max: a}
                  : relation === '<'
                    ? {type, max: addValue(a, -1)}
                    : null;

      if (!base) {
        return null;
      }

      return negate ? {...base, negate: true} : base;

    };


    const range =
      addValueRangeParser(this.keywords.rating, SearchQueryTypes.rating) ||
      addValueRangeParser(this.keywords.personCount, SearchQueryTypes.person_count) ||
      addValueRangeParser(this.keywords.date, SearchQueryTypes.date) ||
      addValueRangeParser(this.keywords.resolution, SearchQueryTypes.resolution);

    if (range) {
      return range;
    }


    const kmFromMatch = new RegExp('^(\\d*(?:\\.\\d+)?)-' + this.keywords.kmFrom + '!?:').exec(str);
    if (kmFromMatch) {
      // the distance can have decimals (e.g. 0.5-km-from:...)
      const distance = parseFloat(kmFromMatch[1]) || 0;
      let from = str.slice(kmFromMatch[0].length);
      if (
        (from.charAt(0) === '(' && from.charAt(from.length - 1) === ')') ||
        (from.charAt(0) === '"' && from.charAt(from.length - 1) === '"')
      ) {
        from = from.slice(1, from.length - 1);
      }

      // Check if the from part matches coordinate pattern (number, number)
      const coordMatch = from.match(/^\s*(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)\s*$/);
      if (coordMatch) {
        // It's a coordinate pair
        const latitude = parseFloat(coordMatch[1]);
        const longitude = parseFloat(coordMatch[2]);
        return {
          type: SearchQueryTypes.distance,
          distance,
          from: {
            GPSData: {
              latitude,
              longitude
            }
          },
          // only add negate if the value is true
          ...(kmFromMatch[0].endsWith('!:') && {
            negate: true,
          }),
        } as DistanceSearch;
      }

      // If not coordinates, treat as location text
      return {
        type: SearchQueryTypes.distance,
        distance,
        from: {value: from},
        // only add negate if the value is true
        ...(kmFromMatch[0].endsWith('!:') && {
          negate: true,
        }),
      } as DistanceSearch;
    }

    if (str.startsWith(this.keywords.orientation + ':')) {
      return {
        type: SearchQueryTypes.orientation,
        landscape:
          str.slice((this.keywords.orientation + ':').length) ===
          this.keywords.landscape,
      } as OrientationSearch;
    }


    if (kwStartsWith(str, this.keywords.sameDay) ||
      new RegExp('^' + SearchQueryParser.humanToRegexpStr(this.keywords.lastNDays) + '!?:').test(str)) {

      const freqStr = str.indexOf('!:') === -1 ? str.slice(str.indexOf(':') + 1) : str.slice(str.indexOf('!:') + 2);
      let freq: DatePatternFrequency | null = null;
      let ago: number | undefined;
      if (freqStr == this.keywords.every_week) {
        freq = DatePatternFrequency.every_week;
      } else if (freqStr == this.keywords.every_month) {
        freq = DatePatternFrequency.every_month;
      } else if (freqStr == this.keywords.every_year) {
        freq = DatePatternFrequency.every_year;
      } else if (new RegExp('^' + SearchQueryParser.humanToRegexpStr(this.keywords.days_ago) + '$').test(freqStr)) {
        freq = DatePatternFrequency.days_ago;
        ago = intFromRegexp(freqStr);
      } else if (new RegExp('^' + SearchQueryParser.humanToRegexpStr(this.keywords.weeks_ago) + '$').test(freqStr)) {
        freq = DatePatternFrequency.weeks_ago;
        ago = intFromRegexp(freqStr);
      } else if (new RegExp('^' + SearchQueryParser.humanToRegexpStr(this.keywords.months_ago) + '$').test(freqStr)) {
        freq = DatePatternFrequency.months_ago;
        ago = intFromRegexp(freqStr);
      } else if (new RegExp('^' + SearchQueryParser.humanToRegexpStr(this.keywords.years_ago) + '$').test(freqStr)) {
        freq = DatePatternFrequency.years_ago;
        ago = intFromRegexp(freqStr);
      }

      if (freq) {
        return {
          type: SearchQueryTypes.date_pattern,
          daysLength: kwStartsWith(str, this.keywords.sameDay) ? 0 : intFromRegexp(str),
          frequency: freq,
          ...((new RegExp('^' + SearchQueryParser.humanToRegexpStr(this.keywords.lastNDays) + '!:').test(str) ||
            str.startsWith(this.keywords.sameDay + '!:')) && {
            negate: true
          }),
          ...(ago !== undefined && !isNaN(ago) && {agoNumber: ago})
        } as DatePatternSearch;
      }
    }

    // lists of media: ids:[1,2] or paths:["2024/a.jpg"]
    for (const listType of [SearchQueryTypes.media_ids, SearchQueryTypes.media_paths]) {
      const kw = this.keywords[SearchQueryTypes[listType] as keyof QueryKeywords];
      if (!kwStartsWith(str, kw)) {
        continue;
      }
      const negate = str.startsWith(kw + '!:');
      const list: unknown = JSON.parse(str.slice(kw.length + (negate ? 2 : 1)));
      const isId = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0;
      const isPath = (v: unknown): boolean => typeof v === 'string';
      if (!Array.isArray(list) || !list.every(listType === SearchQueryTypes.media_ids ? isId : isPath)) {
        throw new Error('Not a list of ' + (listType === SearchQueryTypes.media_ids ? 'ids' : 'paths') + ': ' + str);
      }
      return (listType === SearchQueryTypes.media_ids
        ? {type: listType, ids: list as number[], ...(negate && {negate})} as MediaIdsSearch
        : {type: listType, paths: list as string[], ...(negate && {negate})} as MediaPathsSearch);
    }

    // search terms of extensions: one form, `kw:value`; `kw:(a b)` and `kw:"a b"` are the same
    for (const kw of this.extensionKeywords) {
      if (!str.startsWith(kw + ':')) {
        continue;
      }
      let value = str.slice(kw.length + 1);
      if (value.length > 1 &&
        ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith('(') && value.endsWith(')')))) {
        value = value.slice(1, -1);
      }
      return {type: SearchQueryTypes.extension, keyword: kw, value} as ExtensionSearch;
    }

    // parse text search
    const tmp = TextSearchQueryTypes.map((type) => ({
      key: this.keywords[SearchQueryTypes[type] as keyof QueryKeywords] + ':',
      queryTemplate: {type, value: ''} as TextSearch,
    })).concat(
      TextSearchQueryTypes.map((type) => ({
        key: this.keywords[SearchQueryTypes[type] as keyof QueryKeywords] + '!:',
        queryTemplate: {type, value: '', negate: true} as TextSearch,
      }))
    ).concat(
      TextSearchQueryTypes.map((type) => ({
        key: this.keywords[SearchQueryTypes[type] as keyof QueryKeywords] + '~:',
        queryTemplate: {type, value: '', matchType: TextSearchQueryMatchTypes.globMatch} as TextSearch,
      }))
    ).concat(
      TextSearchQueryTypes.map((type) => ({
        key: this.keywords[SearchQueryTypes[type] as keyof QueryKeywords] + '!~:',
        queryTemplate: {type, value: '', negate: true, matchType: TextSearchQueryMatchTypes.globMatch} as TextSearch,
      }))
    );
    for (const typeTmp of tmp) {
      if (str.startsWith(typeTmp.key)) {
        const ret: TextSearch = Utils.clone(typeTmp.queryTemplate);
        // exact match
        if (
          str.charAt(typeTmp.key.length) === '"' &&
          str.charAt(str.length - 1) === '"'
        ) {
          ret.value = str.slice(typeTmp.key.length + 1, str.length - 1);
          if (ret.matchType !== TextSearchQueryMatchTypes.globMatch) {
            ret.matchType = TextSearchQueryMatchTypes.exact_match;
          }
          // like match
        } else if (
          str.charAt(typeTmp.key.length) === '(' &&
          str.charAt(str.length - 1) === ')'
        ) {
          if (ret.matchType === TextSearchQueryMatchTypes.globMatch) {
            throw new Error('Parentheses groups are not supported for globMatch');
          }
          ret.value = str.slice(typeTmp.key.length + 1, str.length - 1);
        } else {
          ret.value = str.slice(typeTmp.key.length);
        }
        return ret;
      }
    }

    return {type: SearchQueryTypes.any_text, value: str} as TextSearch;
  }

  public stringify(query: SearchQueryDTO | null | undefined): string {
    const ret = this.stringifyOneEntry(query);
    if (ret.charAt(0) === '(' && ret.charAt(ret.length - 1) === ')') {
      return ret.slice(1, ret.length - 1);
    }
    return ret;
  }

  private stringifyOneEntry(query: SearchQueryDTO | null | undefined): string {
    if (!query || !query.type) {
      return '';
    }
    const negateSign = (query as NegatableSearchQuery).negate === true ? '!' : '';
    const colon = negateSign + ':';
    const isGlob = TextSearchQueryTypes.includes(query.type) && (query as TextSearch).matchType === TextSearchQueryMatchTypes.globMatch;
    const op = negateSign + (isGlob ? '~:' : ':');
    switch (query.type) {
      case SearchQueryTypes.AND:
        return (
          '(' +
          (query as SearchListQuery).list
            .map((q) => this.stringifyOneEntry(q))
            .join(' ' + this.keywords.and + ' ') +
          ')'
        );

      case SearchQueryTypes.OR:
        return (
          '(' +
          (query as SearchListQuery).list
            .map((q) => this.stringifyOneEntry(q))
            .join(' ' + this.keywords.or + ' ') +
          ')'
        );

      case SearchQueryTypes.SOME_OF:
        if ((query as SomeOfSearchQuery).min) {
          return (
            (query as SomeOfSearchQuery).min +
            '-' +
            this.keywords.NSomeOf +
            ':(' +
            (query as SearchListQuery).list
              .map((q) => this.stringifyOneEntry(q))
              .join(' ') +
            ')'
          );
        }
        return (
          this.keywords.someOf +
          ':(' +
          (query as SearchListQuery).list
            .map((q) => this.stringifyOneEntry(q))
            .join(' ') +
          ')'
        );


      case SearchQueryTypes.date:
      case SearchQueryTypes.rating:
      case SearchQueryTypes.resolution:
      case SearchQueryTypes.person_count: {
        const dq = query as unknown as RangeSearch;
        let kw = this.keywords.date;
        if (dq.type == SearchQueryTypes.rating) {
          kw = this.keywords.rating;
        }
        if (dq.type == SearchQueryTypes.resolution) {
          kw = this.keywords.resolution;
        }
        if (dq.type == SearchQueryTypes.person_count) {
          kw = this.keywords.personCount;
        }
        let minStr: string | null = '' + dq.min;
        let maxStr: string | null = '' + dq.max;
        if (dq.type == SearchQueryTypes.date) {
          minStr = SearchQueryParser.stringifyDate(dq.min);
          maxStr = SearchQueryParser.stringifyDate(dq.max);
        }

        // a missing bound counts as NaN, like isNaN(undefined)
        const min = dq.min ?? NaN;
        const max = dq.max ?? NaN;
        if (isNaN(min) && isNaN(max)) {
          return '';
        }
        if (dq.min == dq.max) {
          return (
            kw +
            negateSign +
            '=' +
            minStr
          );
        } else if (!isNaN(min) && !isNaN(max)) {
          return (
            kw +
            negateSign +
            ':' +
            minStr +
            '..' +
            maxStr
          );
        } else if (!isNaN(min)) {
          return (
            kw +
            negateSign +
            '>=' +
            minStr);
        }
        return (
          kw +
          negateSign +
          '<=' +
          maxStr);
      }

      case SearchQueryTypes.distance: {
        const distanceQuery = query as DistanceSearch;
        const value = distanceQuery.from.value;
        const coords = distanceQuery.from.GPSData;

        let locationStr = '';
        if (value) {
          // If we have location text, use that
          locationStr = value;
        } else if (coords && coords.latitude != null && coords.longitude != null) {
          // If we only have coordinates, use them
          locationStr = `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`;
        }

        // Add brackets if the location string contains spaces
        if (locationStr.indexOf(' ') !== -1) {
          locationStr = `(${locationStr})`;
        }

        return `${distanceQuery.distance}-${this.keywords.kmFrom}${colon}${locationStr}`;
      }

      case SearchQueryTypes.orientation:
        return (
          this.keywords.orientation +
          ':' +
          ((query as OrientationSearch).landscape
            ? this.keywords.landscape
            : this.keywords.portrait)
        );
      case SearchQueryTypes.date_pattern: {
        const q = (query as DatePatternSearch);
        q.daysLength = q.daysLength || 0;
        let strBuilder = '';
        if (q.daysLength <= 0) {
          strBuilder += this.keywords.sameDay;
        } else {
          strBuilder += this.keywords.lastNDays.replace(/%d/g, q.daysLength.toString());
        }
        if (q.negate === true) {
          strBuilder += '!';
        }
        strBuilder += ':';
        switch (q.frequency) {
          case DatePatternFrequency.every_week:
            strBuilder += this.keywords.every_week;
            break;
          case DatePatternFrequency.every_month:
            strBuilder += this.keywords.every_month;
            break;
          case DatePatternFrequency.every_year:
            strBuilder += this.keywords.every_year;
            break;
          case DatePatternFrequency.days_ago:
            strBuilder += this.keywords.days_ago.replace(/%d/g, (q.agoNumber || 0).toString());
            break;
          case DatePatternFrequency.weeks_ago:
            strBuilder += this.keywords.weeks_ago.replace(/%d/g, (q.agoNumber || 0).toString());
            break;
          case DatePatternFrequency.months_ago:
            strBuilder += this.keywords.months_ago.replace(/%d/g, (q.agoNumber || 0).toString());
            break;
          case DatePatternFrequency.years_ago:
            strBuilder += this.keywords.years_ago.replace(/%d/g, (q.agoNumber || 0).toString());
            break;
        }
        return strBuilder;
      }
      case SearchQueryTypes.any_text:
        if (!(query as TextSearch).negate &&
          (typeof (query as TextSearch).matchType === 'undefined' ||
            (query as TextSearch).matchType === TextSearchQueryMatchTypes.like) &&
          !/\s/.test((query as TextSearch).value)) {
          return SearchQueryParser.stringifyText(
            (query as TextSearch).value,
            (query as TextSearch).matchType
          );
        } else {
          return (
            this.keywords[SearchQueryTypes[query.type] as keyof QueryKeywords] +
            op +
            SearchQueryParser.stringifyText(
              (query as TextSearch).value,
              (query as TextSearch).matchType
            )
          );
        }

      case SearchQueryTypes.person:
      case SearchQueryTypes.position:
      case SearchQueryTypes.keyword:
      case SearchQueryTypes.caption:
      case SearchQueryTypes.file_name:
      case SearchQueryTypes.directory:
        if (!(query as TextSearch).value) {
          return '';
        }
        return (
          this.keywords[SearchQueryTypes[query.type] as keyof QueryKeywords] +
          op +
          SearchQueryParser.stringifyText(
            (query as TextSearch).value,
            (query as TextSearch).matchType
          )
        );

      case SearchQueryTypes.media_ids:
        return this.keywords.media_ids + colon + SearchQueryParser.stringifyList((query as MediaIdsSearch).ids);

      case SearchQueryTypes.media_paths:
        return this.keywords.media_paths + colon + SearchQueryParser.stringifyList((query as MediaPathsSearch).paths);

      case SearchQueryTypes.extension: {
        const value = (query as ExtensionSearch).value;
        if (!value) {
          return '';
        }
        // brackets only for several words; quotation marks if the value has a bracket itself
        const wrapped = /[()]/.test(value) ? '"' + value + '"' : /\s/.test(value) ? '(' + value + ')' : value;
        return (query as ExtensionSearch).keyword + ':' + wrapped;
      }

      default:
        throw new Error('Unknown type: ' + query.type);
    }
  }
}
