import {TestBed} from '@angular/core/testing';
import {SortingMethodSettingsEntryComponent} from './sorting-method.settings-entry.component';
import {NotificationService} from '../../../../../model/notification.service';
import {SortByTypes} from '../../../../../../../common/entities/SortingMethods';

describe('SortingMethodSettingsEntryComponent', () => {
  const create = (): SortingMethodSettingsEntryComponent => {
    TestBed.configureTestingModule({
      providers: [{provide: NotificationService, useValue: {error: (): void => undefined}}]
    });
    return TestBed.runInInjectionContext(() => new SortingMethodSettingsEntryComponent());
  };

  it('should be valid once it has a sorting method', () => {
    const component = create();
    component.writeValue({method: SortByTypes.Date, ascending: true});
    expect(component.validate()).toBeNull();
  });

  it('should be required without a sorting method', () => {
    const component = create();
    expect(component.validate()).toEqual({required: true});
    component.writeValue(null as never);
    expect(component.validate()).toEqual({required: true});
  });
});
