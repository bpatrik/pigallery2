import {Injectable} from '@angular/core';
import {SearchQueryParser} from '../../../../../common/SearchQueryParser';
import {SearchQueryDTO} from '../../../../../common/entities/SearchQueryDTO';
import {SearchQueryUtils} from '../../../../../common/SearchQueryUtils';

@Injectable({providedIn: 'root'})
export class SearchQueryParserService {
  private readonly parser: SearchQueryParser;

  constructor() {
    this.parser = new SearchQueryParser();
  }

  /**
   * Parses the text of the user: empty brackets (e.g. 'abba or ()') are dropped, the server refuses them.
   */
  public parse(str: string): SearchQueryDTO {
    return SearchQueryUtils.removeEmptyGroups(this.parser.parse(str));
  }

  stringify(query: SearchQueryDTO | null | undefined): string {
    return this.parser.stringify(SearchQueryUtils.stripDefault(query));
  }
}
