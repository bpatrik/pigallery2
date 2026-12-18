import { Component, OnDestroy, TemplateRef, inject, signal } from '@angular/core';
import {AutoCompleteService} from './autocomplete.service';
import {ActivatedRoute, Params, Router} from '@angular/router';
import {Subscription} from 'rxjs';
import {QueryParams} from '../../../../../common/QueryParams';
import {MetadataSearchQueryTypes, SearchQueryDTO, SearchQueryTypes, TextSearch,} from '../../../../../common/entities/SearchQueryDTO';
import {BsModalService} from 'ngx-bootstrap/modal';
import {BsModalRef} from 'ngx-bootstrap/modal';
import {SearchQueryParserService} from './search-query-parser.service';
import {AlbumsService} from '../../albums/albums.service';
import {Config} from '../../../../../common/config/public/Config';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {Utils} from '../../../../../common/Utils';
import {FormsModule} from '@angular/forms';
import {GallerySearchFieldBaseComponent} from './search-field-base/search-field-base.gallery.component';
import {NgIconComponent} from '@ng-icons/core';
import {GallerySearchQueryBuilderComponent} from './query-builder/query-bulder.gallery.component';

import {SavedSearchPopupComponent} from '../../albums/saved-search-popup/saved-search-popup.component';
import {SearchQueryUtils} from '../../../../../common/SearchQueryUtils';

@Component({
  selector: 'app-gallery-search',
  templateUrl: './search.gallery.component.html',
  styleUrl: './search.gallery.component.css',
  providers: [AutoCompleteService],
  imports: [
    FormsModule,
    GallerySearchFieldBaseComponent,
    NgIconComponent,
    GallerySearchQueryBuilderComponent,
    SavedSearchPopupComponent
]
})
export class GallerySearchComponent implements OnDestroy {
  private searchQueryParserService = inject(SearchQueryParserService);
  private albumService = inject(AlbumsService);
  private route = inject(ActivatedRoute);
  router = inject(Router);
  private modalService = inject(BsModalService);
  authenticationService = inject(AuthenticationService);

  public readonly searchQueryDTO = signal<SearchQueryDTO>({type: SearchQueryTypes.any_text, value: ''} as TextSearch);
  public readonly rawSearchText = signal('');
  mouseOverAutoComplete = false;
  readonly SearchQueryTypes: typeof SearchQueryTypes;
  public readonly MetadataSearchQueryTypes: {
    value: string;
    key: SearchQueryTypes;
  }[];
  public saveSearchName = '';
  private searchModalRef: BsModalRef | null = null;
  private readonly subscription: Subscription | null = null;
  private saveSearchModalRef: BsModalRef | null = null;

  constructor() {
    this.SearchQueryTypes = SearchQueryTypes;
    this.MetadataSearchQueryTypes = MetadataSearchQueryTypes.map((v) => ({
      key: v,
      value: SearchQueryTypes[v],
    }));

    this.subscription = this.route.params.subscribe((params: Params): void => {
      // the gallery and the search share this component: a folder clears the text of the last search
      if (!params[QueryParams.gallery.search.query]) {
        this.searchQueryDTO.set({type: SearchQueryTypes.any_text, value: ''} as TextSearch);
        this.rawSearchText.set('');
        return;
      }
      const searchQuery: string = params[QueryParams.gallery.search.query];
      if (searchQuery) {
        const query = SearchQueryUtils.parseURLifiedQuery(searchQuery) ?? {type: SearchQueryTypes.any_text, value: ''} as TextSearch;
        this.searchQueryDTO.set(SearchQueryUtils.removeEmptyGroups(query));
        this.onQueryChange();
      }
    });
  }

  get CanCreateAlbum(): boolean {
    return (
      Config.Album.enabled &&
      this.authenticationService.isAuthorized(Config.Album.writeAccessMinRole)
    );
  }

  get HTMLSearchQuery(): string {
    return SearchQueryUtils.urlify(this.searchQueryDTO());
  }

  ngOnDestroy(): void {
    if (this.subscription !== null) {
      this.subscription.unsubscribe();
    }
  }

  public async openSearchModal(template: TemplateRef<unknown>): Promise<void> {
    this.searchModalRef = this.modalService.show(template, {
      class: 'modal-lg',
    });
    document.body.style.paddingRight = '0px';
  }

  public hideSearchModal(): void {
    this.searchModalRef?.hide();
    this.searchModalRef = null;
  }

  public async openSaveSearchModal(template: TemplateRef<unknown>): Promise<void> {
    this.saveSearchModalRef = this.modalService.show(template, {
      class: 'modal-lg',
    });
    document.body.style.paddingRight = '0px';
  }

  public hideSaveSearchModal(): void {
    this.saveSearchModalRef?.hide();
    this.saveSearchModalRef = null;
  }

  public onQueryChange(): void {
    if (Utils.equalsFilter(this.searchQueryParserService.parse(this.rawSearchText()), this.searchQueryDTO())) {
      return;
    }

    this.rawSearchText.set(this.searchQueryParserService.stringify(
      this.searchQueryDTO()
    ));
  }

  validateRawSearchText(): void {
    try {
      this.searchQueryDTO.set(this.searchQueryParserService.parse(
        this.rawSearchText()
      ));
    } catch (e) {
      console.error(e);
    }
  }

  Search(): void {
    // an empty search would list every photo
    if (this.rawSearchText().trim() === '' || SearchQueryUtils.isQueryEmpty(this.searchQueryDTO())) {
      return;
    }
    this.router
      .navigate(['/search', this.HTMLSearchQuery])
      .catch(console.error);
  }

  searchFromModal(): void {
    this.hideSearchModal();
    this.Search();
  }

  async saveSearch(): Promise<void> {
    await this.albumService.addSavedSearch(
      this.saveSearchName,
      SearchQueryUtils.stripDefault(this.searchQueryDTO())
    );
    this.hideSaveSearchModal();
  }
}


