export interface PersonDTO {
  cache?: PersonCacheDTO;
  id: number;
  name: string;
  // true: the face thumbnail is not generated yet. The client shows the person icon until it is loaded
  missingThumbnail?: boolean;
  // true: there is nothing to cut a face thumbnail from (the person is only on videos, or on photos without a face region).
  // The client keeps the person icon and does not request a thumbnail
  noThumbnail?: boolean;
  isFavourite: boolean;
}

export interface PersonCacheDTO {
  count: number;
}


