import {Pipe, PipeTransform} from '@angular/core';
import {GroupSortByTypes} from '../../../common/entities/SortingMethods';
import {EnumTranslations} from '../ui/EnumTranslations';

@Pipe({
    name: 'stringifySorting'
})
export class StringifySortingMethod implements PipeTransform {

  transform(method: number): string {
    return EnumTranslations[GroupSortByTypes[method]];
  }
}

