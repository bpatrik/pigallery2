import {ExtensionActionHelper} from './extension-action.helper';
import type {ClientExtensionSection} from './extension.service';
import {MediaDTO} from '../../../../common/entities/MediaDTO';
import {UserRoles} from '../../../../common/entities/UserDTO';

describe('ExtensionActionHelper', () => {
  describe('mediaSections', () => {
    const section = (id: string, extra: Partial<ClientExtensionSection> = {}): ClientExtensionSection => ({
      extensionId: 'ext', id, key: 'ext/' + id, element: 'client/' + id + '.mjs', placements: {lightbox: {}}, ...extra
    });
    const photo = (name: string, rating?: number): MediaDTO =>
      ({name, directory: {name: 'trip', path: './'}, metadata: {size: {width: 1, height: 1}, creationDate: 0, fileSize: 1, rating}} as MediaDTO);

    it('should keep the sections whose `when` matches the media and the role', () => {
      const sections = [
        section('all'),
        section('rated', {when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}),
        section('videos', {when: {media: 'video'}}),
        section('for-admins', {when: {minRole: UserRoles.Admin}})
      ];
      const ids = (media: MediaDTO | undefined, role: UserRoles): string[] =>
        ExtensionActionHelper.mediaSections(sections, media, role).map(s => s.id);
      expect(ids(photo('lake.jpg'), UserRoles.Admin)).toEqual(['all', 'for-admins']);
      expect(ids(photo('rated.jpg', 5), UserRoles.User)).toEqual(['all', 'rated']);
      expect(ids(undefined, UserRoles.Admin)).toEqual([]);
    });
  });
});
