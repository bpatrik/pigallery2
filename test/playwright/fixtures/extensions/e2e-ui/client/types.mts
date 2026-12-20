// The types that the server and the client modules of the e2e extension share. Types only: nothing of it is loaded.

/** What the note popup submits. */
export interface PopupNote {
  note: string;
}

/** A run of a note action, as the /runs route lists it. */
export interface NoteRun {
  user: string;
  /** The name of the media; of a gallery action 'folder:<path>' or 'search'. */
  media: string;
  note: string;
}
