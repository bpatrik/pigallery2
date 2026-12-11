// A helper of the note popup in its assets folder: the popup imports it with a relative URL.
import type {MediaDTO} from '../../../../../../../src/common/entities/MediaDTO.js';

export const mediaText = (items: MediaDTO[]): string => 'Media: ' + items.map(m => m.name).join(', ');
