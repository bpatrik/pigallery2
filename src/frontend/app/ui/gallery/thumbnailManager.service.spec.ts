import {TestBed} from '@angular/core/testing';
import {ThumbnailManagerService} from './thumbnailManager.service';
import {ThumbnailLoaderService} from './thumbnailLoader.service';
import {PersonDTO} from '../../../../common/entities/PersonDTO';

describe('ThumbnailManagerService', () => {
  const loadPersonThumbnail = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    loadPersonThumbnail.mockReset();
    TestBed.configureTestingModule({
      providers: [{provide: ThumbnailLoaderService, useValue: {loadPersonThumbnail}}]
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const thumbnailOf = async (person: Partial<PersonDTO>) => {
    const thumbnail = TestBed.inject(ThumbnailManagerService).getPersonThumbnail({id: 1, name: 'Alice', isFavourite: false, ...person});
    await vi.advanceTimersByTimeAsync(10);
    return thumbnail;
  };

  it('should load the missing thumbnail of a person', async () => {
    await thumbnailOf({missingThumbnail: true});
    expect(loadPersonThumbnail).toHaveBeenCalledTimes(1);
  });

  it('should not request a thumbnail of a person who can not have one', async () => {
    const thumbnail = await thumbnailOf({noThumbnail: true});
    expect(loadPersonThumbnail).not.toHaveBeenCalled();
    expect(thumbnail.Available).toBe(false);
  });
});
