import {Component, input, output} from '@angular/core';
import {NgIconComponent} from '@ng-icons/core';
import {SearchQueryTypes} from '../../../../../../common/entities/SearchQueryDTO';
import {AutoCompleteRenderItem} from '../AutoCompleteRenderItem';

/**
 * The suggestions under a search text field (the search bar, a text row of the query builder).
 * The field keeps the keyboard: it picks with the arrow keys and takes with Enter.
 */
@Component({
  selector: 'app-gallery-search-autocomplete-list',
  templateUrl: './autocomplete-list.search.gallery.component.html',
  styleUrl: './autocomplete-list.search.gallery.component.css',
  imports: [NgIconComponent]
})
export class GallerySearchAutoCompleteListComponent {
  readonly items = input.required<AutoCompleteRenderItem[]>();
  // the index of the picked suggestion, -1: none
  readonly highlighted = input(-1);
  // the field points at the list with aria-controls
  readonly listId = input.required<string>();
  // the arrow at the end of a suggestion: fills in the suggestion without taking it like a click
  readonly showInsert = input(true);

  // a click on a suggestion
  readonly pick = output<AutoCompleteRenderItem>();
  // a click on the insert arrow of a suggestion
  readonly insert = output<AutoCompleteRenderItem>();
  // the mouse moved onto a suggestion
  readonly highlight = output<number>();
  // whether the mouse is over the list: a click there takes the focus from the field first
  readonly hoverChange = output<boolean>();

  readonly SearchQueryTypes = SearchQueryTypes;

  onInsert(item: AutoCompleteRenderItem, $event: Event): void {
    // the arrow sits in the suggestion, whose click takes the suggestion
    $event.stopPropagation();
    this.insert.emit(item);
  }
}
