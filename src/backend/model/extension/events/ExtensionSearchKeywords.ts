import {ExtensionSearch, MediaIdsSearch, SearchListQuery, SearchQueryDTO, SearchQueryTypes} from '../../../../common/entities/SearchQueryDTO';
import {defaultQueryKeywords} from '../../../../common/SearchQueryParser';
import {Utils} from '../../../../common/Utils';
import {SearchQueryUtils} from '../../../../common/SearchQueryUtils';
import {IExtensionSearchConverter} from '../IExtension';
import {Logger} from '../../../Logger';

const LOG_TAG = '[ExtensionSearchKeywords]';

/**
 * The search terms of the extensions (e.g. `similar:(red car)`) and how they turn into the app's own query.
 * One set for the whole life of the app, like the events: SearchManager reads it, the extension objects add to it and remove from it.
 * If two extensions add the same keyword, the second one is skipped.
 */
export class ExtensionSearchKeywords {
  /** How long a converted projection is reused: the projection is built on every request (e.g. every thumbnail of a page). */
  public static readonly PROJECTION_TTL = 10 * 1000;
  private static readonly PROJECTIONS_MAX = 100;
  private readonly converters = new Map<string, IExtensionSearchConverter>();
  // the raw projection (JSON) -> its converted query; the same object for every request, so its projection key is computed once
  private readonly projections = new Map<string, { query: SearchQueryDTO, until: number }>();

  /**
   * Why the keyword can't be added, null if it can.
   */
  public validate(keyword: unknown, convert: unknown): string | null {
    if (typeof keyword !== 'string' || !/^\p{L}[\p{L}\p{N}_-]*$/u.test(keyword)) {
      return 'the keyword has to start with a letter and have only letters, digits, "-" and "_".';
    }
    if ((Object.values(defaultQueryKeywords) as string[]).includes(keyword)) {
      return 'it is a keyword of the app.';
    }
    if (this.converters.has(keyword)) {
      return 'another extension has it already.';
    }
    if (typeof convert !== 'function') {
      return 'the converter has to be a function.';
    }
    return null;
  }

  public add(keyword: string, convert: IExtensionSearchConverter): void {
    this.converters.set(keyword, convert);
    this.projections.clear();
  }

  public remove(keyword: string, convert: IExtensionSearchConverter): void {
    if (this.converters.get(keyword) === convert) {
      this.converters.delete(keyword);
      this.projections.clear();
    }
  }

  /**
   * The query with its extension search terms replaced by what their extensions return (SearchManager.prepareQuery).
   * Changes the query: pass a copy.
   * Throws if no extension has a keyword (e.g. it is switched off) or an extension fails.
   */
  public async convertAll(query: SearchQueryDTO): Promise<SearchQueryDTO> {
    const list: unknown = (query as SearchListQuery).list;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; ++i) {
        list[i] = await this.convertAll(list[i] as SearchQueryDTO);
      }
    }
    if (query.type === SearchQueryTypes.extension) {
      return this.convert(query as ExtensionSearch);
    }
    return query;
  }

  /**
   * The projection of a user (allow and block lists, the search of a sharing) with its extension search terms converted,
   * so the projection key (and with it the per-user caches) follows the extension's data (SessionManager).
   * Fails closed: if an extension is missing or fails, the projection matches nothing (a failing term of a block list must not show everything).
   * Reused for PROJECTION_TTL, so a change of the extension's data reaches the user that much later. Don't change the returned query.
   */
  public async convertProjection(query: SearchQueryDTO | null): Promise<SearchQueryDTO | null> {
    if (!query || !SearchQueryUtils.hasType(query, SearchQueryTypes.extension)) {
      return query;
    }
    const key = JSON.stringify(query);
    const cached = this.projections.get(key);
    if (cached && cached.until > Date.now()) {
      return cached.query;
    }
    let converted: SearchQueryDTO;
    try {
      converted = await this.convertAll(Utils.clone(query));
    } catch (e) {
      Logger.warn(LOG_TAG, 'A search term of an extension in an allow or block list failed, the user sees nothing: ' + (e as Error)?.message);
      converted = {type: SearchQueryTypes.media_ids, ids: []} as MediaIdsSearch;
    }
    this.projections.delete(key); // re-added as the newest
    if (this.projections.size >= ExtensionSearchKeywords.PROJECTIONS_MAX) {
      this.projections.delete(this.projections.keys().next().value as string);
    }
    this.projections.set(key, {query: converted, until: Date.now() + ExtensionSearchKeywords.PROJECTION_TTL});
    return converted;
  }

  /**
   * The query of the app's own types that the extension turned the search term into.
   * Throws if no extension has the keyword (e.g. it is switched off) or the extension fails.
   */
  private async convert(query: ExtensionSearch): Promise<SearchQueryDTO> {
    const convert = this.converters.get(query.keyword);
    if (!convert) {
      throw new Error(`No extension handles the search keyword '${query.keyword}'.`);
    }
    let result: SearchQueryDTO;
    try {
      result = await convert(query.value ?? '');
    } catch (e) {
      throw new Error(`The extension of the search keyword '${query.keyword}' failed: ${(e as Error)?.message ?? e}`, {cause: e});
    }
    if (!result || typeof result !== 'object' || typeof result.type !== 'number') {
      throw new Error(`The extension of the search keyword '${query.keyword}' returned no search query.`);
    }
    // the app changes the query while it builds the SQL: keep the extension's own object (e.g. a cached one) as it is
    return query.negate ? SearchQueryUtils.negate(result) : Utils.clone(result);
  }
}

export const extensionSearchKeywords = new ExtensionSearchKeywords();
