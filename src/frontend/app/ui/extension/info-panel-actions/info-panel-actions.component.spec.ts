import {ComponentFixture, TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {InfoPanelActionsComponent} from './info-panel-actions.component';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionAction} from '../extension.service';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';

describe('InfoPanelActionsComponent', () => {
  let fixture: ComponentFixture<InfoPanelActionsComponent>;
  const infoPanelActions = signal<ClientExtensionAction[]>([]);
  const user = signal<{ role: UserRoles } | null>({role: UserRoles.Admin});

  const action = (id: string, extra: Partial<ClientExtensionAction> = {}): ClientExtensionAction => ({
    extensionId: 'ext', id, label: 'Label of ' + id, svgIcon: {items: '<path d="M0 0"/>'},
    target: 'media', placements: {infoPanel: {}}, action: {after: 'none'}, ...extra
  });
  const photo = (name: string, rating?: number): MediaDTO =>
    ({name, directory: {name: 'trip', path: './'}, metadata: {size: {width: 1, height: 1}, creationDate: 0, fileSize: 1, rating}} as MediaDTO);
  const rows = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('.extension-actions .extension-action'));
  const setMedia = (media: MediaDTO): void => {
    fixture.componentRef.setInput('media', media);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    user.set({role: UserRoles.Admin});
    infoPanelActions.set([
      action('everywhere'),
      action('rated', {when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}),
      action('for-admins', {when: {minRole: UserRoles.Admin}}),
      action('indicator', {action: undefined})
    ]);
    await TestBed.configureTestingModule({
      imports: [InfoPanelActionsComponent],
      providers: [
        {provide: ExtensionService, useValue: {infoPanelActions}},
        {provide: AuthenticationService, useValue: {user}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(InfoPanelActionsComponent);
    setMedia(photo('lake.jpg'));
  });

  it('should show the matching ones as buttons with their labels', () => {
    expect(rows().map(r => [r.tagName, r.textContent!.trim()])).toEqual([
      ['BUTTON', 'Label of everywhere'],
      ['BUTTON', 'Label of for-admins'],
      // an indicator is not clickable
      ['SPAN', 'Label of indicator']
    ]);
  });

  it('should check `when` again for another media and role', () => {
    setMedia(photo('rated.jpg', 5));
    expect(rows().map(r => r.textContent!.trim())).toContain('Label of rated');

    user.set({role: UserRoles.User});
    fixture.detectChanges();
    expect(rows().map(r => r.textContent!.trim())).not.toContain('Label of for-admins');
  });

  it('should send the clicked action', () => {
    const clicked = vi.fn();
    fixture.componentInstance.action.subscribe(clicked);
    rows()[0].click();
    expect(clicked).toHaveBeenCalledWith(infoPanelActions()[0]);
  });

  it('should show nothing without actions', () => {
    infoPanelActions.set([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.extension-actions')).toBeNull();
  });
});
