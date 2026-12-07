// A helper of the note popup in its assets folder: the popup imports it with a relative URL.
export const mediaText = (items) => 'Media: ' + items.map(m => m.name).join(', ');
