import {expect} from 'chai';
import {ExtensionActionUtils} from '../../../src/common/ExtensionActionUtils';
import {MediaDTO} from '../../../src/common/entities/MediaDTO';

describe('ExtensionActionUtils', () => {
  const media = (name: string): MediaDTO =>
    ({name, directory: {name: 'trip', path: './'}, metadata: {size: {width: 1, height: 1}, creationDate: 0, fileSize: 1}} as MediaDTO);

  describe('when.fileExtensions', () => {
    it('should match the end of the name, without the dot and in any case', () => {
      expect(ExtensionActionUtils.matchesFileExtension(['mkv'], 'Movie.MKV')).to.equal(true);
      expect(ExtensionActionUtils.matchesFileExtension(['AVI', 'mkv'], 'clip.avi')).to.equal(true);
      expect(ExtensionActionUtils.matchesFileExtension(['tar.gz'], 'backup.tar.gz')).to.equal(true);
      expect(ExtensionActionUtils.matchesFileExtension(['gz'], 'backup.tar.gz')).to.equal(true);
      expect(ExtensionActionUtils.matchesFileExtension(['ÁRVÍZTŰRŐ'], 'tükörfúrógép.árvíztűrő')).to.equal(true);
    });

    it('should not match another extension, a part of one or a name without the dot', () => {
      expect(ExtensionActionUtils.matchesFileExtension(['mkv'], 'movie.mp4')).to.equal(false);
      expect(ExtensionActionUtils.matchesFileExtension(['kv'], 'movie.mkv')).to.equal(false);
      expect(ExtensionActionUtils.matchesFileExtension(['mkv'], 'mkv')).to.equal(false);
    });

    it('should narrow when together with its other parts', () => {
      expect(ExtensionActionUtils.matchesWhen({fileExtensions: ['mkv']}, media('a.mkv'), undefined)).to.equal(true);
      expect(ExtensionActionUtils.matchesWhen({fileExtensions: ['mkv']}, media('a.jpg'), undefined)).to.equal(false);
      expect(ExtensionActionUtils.matchesWhen({fileExtensions: ['mkv'], media: 'photo'}, media('a.mkv'), undefined)).to.equal(false);
    });
  });
});
