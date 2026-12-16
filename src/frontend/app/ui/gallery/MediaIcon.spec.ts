import {MediaIcon} from './MediaIcon';
import {MediaDTO} from '../../../../common/entities/MediaDTO';

describe('MediaIcon', () => {
  const icon = new MediaIcon({name: 'a.jpg'} as MediaDTO);
  const originalSizes = [...MediaIcon.sortedThumbnailSizes];
  const setSizes = (sizes: number[]): void => {
    MediaIcon.sortedThumbnailSizes.splice(0, Infinity, ...sizes);
  };
  const setPixelRatio = (ratio: number): void => {
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(ratio);
  };

  beforeEach(() => setSizes([320, 540, 1080, 2160]));

  afterEach(() => {
    setSizes(originalSizes);
    vi.restoreAllMocks();
  });

  it('should pick the thumbnail size in device pixels', () => {
    setPixelRatio(1);
    expect(icon.getMediaSize(300, 300)).toBe(320);
    setPixelRatio(2.6);
    expect(icon.getMediaSize(300, 300)).toBe(1080);
  });

  // a size is the shorter side of the thumbnail
  it('should pick the thumbnail size for the shorter side of the area', () => {
    setPixelRatio(1);
    expect(icon.getMediaSize(1920, 1080)).toBe(1080);
    setPixelRatio(2.6);
    expect(icon.getMediaSize(412, 860)).toBe(1080);
    expect(icon.getMediaSize(860, 412)).toBe(1080);
  });

  it('should not pick a visibly smaller thumbnail size than the area', () => {
    setPixelRatio(1);
    expect(icon.getMediaSize(600, 400)).toBe(540);
    expect(icon.getMediaSize(2560, 1440)).toBe(2160);
    setPixelRatio(2.6);
    expect(icon.getMediaSize(407, 271)).toBe(1080);
  });

  it('should pick a slightly smaller thumbnail size instead of a much bigger one', () => {
    setPixelRatio(3);
    expect(icon.getMediaSize(390, 844)).toBe(1080); // needs 1170
  });

  it('should pick the biggest thumbnail size if none covers the area', () => {
    setPixelRatio(2);
    expect(icon.getMediaSize(3840, 2160)).toBe(2160);
  });
});
