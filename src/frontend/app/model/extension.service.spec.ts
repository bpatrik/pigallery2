import {TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import '../../../common/config/public/Config';
import {ExtensionService} from './extension.service';
import {AuthenticationService} from './network/authentication.service';
import {NetworkService} from './network/network.service';
import {UserRoles} from '../../../common/entities/UserDTO';
import {UIExtensionDTO} from '../../../common/entities/extension/IClientUIConfig';

describe('ExtensionService', () => {
  const user = signal<{ role: UserRoles } | null>(null);
  let network: { getJson: ReturnType<typeof vi.fn> };

  const config = (id: string): UIExtensionDTO[] => [{
    extensionId: 'ext',
    actions: [
      {id, label: id, svgIcon: {items: ''}, target: 'media', placements: ['mediaTile']},
      // a later placement is not a media tile action
      {id: 'elsewhere', label: 'x', svgIcon: {items: ''}, target: 'media', placements: ['lightbox' as 'mediaTile']}
    ]
  }];

  beforeEach(() => {
    user.set(null);
    network = {getJson: vi.fn(() => Promise.resolve(config('for-user')))};
    TestBed.configureTestingModule({
      providers: [
        {provide: AuthenticationService, useValue: {user}},
        {provide: NetworkService, useValue: network},
      ]
    });
  });

  it('should load the actions again after login and logout', async () => {
    const service = TestBed.inject(ExtensionService);
    TestBed.tick();
    // the page brought the actions of its user
    expect(network.getJson).not.toHaveBeenCalled();
    expect(service.mediaTileActions()).toEqual([]);

    user.set({role: UserRoles.User});
    TestBed.tick();
    await Promise.resolve();
    expect(network.getJson).toHaveBeenCalledWith('/extension/ui-config');
    expect(service.mediaTileActions().map(a => [a.extensionId, a.id])).toEqual([['ext', 'for-user']]);

    network.getJson.mockResolvedValueOnce([]);
    user.set(null);
    TestBed.tick();
    await Promise.resolve();
    expect(network.getJson).toHaveBeenCalledTimes(2);
    expect(service.mediaTileActions()).toEqual([]);
  });

  // the service starts with the first tile, which may come after the login on the login page (that brought no actions)
  it('should load them if the user logged in before the service started, and only once per role', async () => {
    user.set({role: UserRoles.User});
    const service = TestBed.inject(ExtensionService);
    TestBed.tick();
    await Promise.resolve();
    expect(network.getJson).toHaveBeenCalledTimes(1);
    expect(service.mediaTileActions().map(a => a.id)).toEqual(['for-user']);

    user.set({role: UserRoles.User});
    TestBed.tick();
    expect(network.getJson).toHaveBeenCalledTimes(1);
  });
});
