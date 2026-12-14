import {expect} from 'chai';
import {ClientPhotoConfig} from '../../../../src/common/config/public/ClientConfig';

describe('ClientPhotoConfig', () => {
  // the first size is the default one, and a changed client config reloads the open pages
  it('should not change the order of the sizes when generating the thumbnail map', () => {
    const config = new ClientPhotoConfig();
    config.iconSize = 45;
    config.thumbnailSizes = [320, 540, 1080, 2160];

    const map = config.generateThumbnailMap();

    expect(Object.keys(map).map(Number)).to.deep.equal([45, 320, 540, 1080, 2160]);
    expect(config.thumbnailSizes).to.deep.equal([320, 540, 1080, 2160]);
  });
});
