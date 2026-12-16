import {Injectable, Signal, computed} from '@angular/core';
import {defaultQueryKeywords, SearchQueryParser} from '../../../../../common/SearchQueryParser';
import {SearchQueryDTO} from '../../../../../common/entities/SearchQueryDTO';
import {SearchQueryUtils} from '../../../../../common/SearchQueryUtils';
import {extensionSearchKeywords} from '../../extension/extension-search-keywords';

@Injectable({providedIn: 'root'})
export class SearchQueryParserService {
  /** The search keywords of the extensions, e.g. 'similar' for `similar:(red car)`. */
  public readonly extensionKeywords: Signal<string[]> = extensionSearchKeywords.asReadonly();
  private readonly parser = computed(() => new SearchQueryParser(defaultQueryKeywords, this.extensionKeywords()));

  public parse(str: string): SearchQueryDTO {
    return this.parser().parse(str);
  }

  stringify(query: SearchQueryDTO | null | undefined): string {
    return this.parser().stringify(SearchQueryUtils.stripDefault(query));
  }
}
