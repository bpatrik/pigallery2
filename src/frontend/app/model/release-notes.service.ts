import {Injectable, computed, effect, inject, resource, signal, untracked} from '@angular/core';
import {NetworkService} from './network/network.service';
import {AuthenticationService} from './network/authentication.service';
import {ReleaseNotesDTO} from '../../../common/entities/ReleaseNotesDTO';
import {Utils} from '../../../common/Utils';

export interface ReleaseNotes extends ReleaseNotesDTO {
  // the edge versions that the lines of the notes were added in (see EdgeTag)
  edgeVersions: string[];
}

/**
 * The build info and release notes of the running version, only for admins.
 * Opens the "What's new" popup once per version, until the admin confirms it.
 * On edge, once lines were added since the version the admin confirmed.
 */
@Injectable({providedIn: 'root'})
export class ReleaseNotesService {
  public static readonly ReleasesUrl = 'https://github.com/bpatrik/pigallery2/releases';
  // between releases, every line of RELEASE_NOTES.md ends with the edge version it was added in, e.g. " [3.9.4-edge]"
  private static readonly EdgeTag = / \[(\d+\.\d+\.\d+-edge)\][ \t]*$/gm;

  private networkService = inject(NetworkService);
  private authService = inject(AuthenticationService);

  // loads once an admin is logged in
  public readonly releaseNotes = resource({
    params: () => this.authService.isAdmin() ? true : undefined,
    loader: async () => {
      const dto = await this.networkService.getJson<ReleaseNotesDTO>('/admin/release-notes');
      return {...dto, notes: ReleaseNotesService.cleanNotes(dto.notes), edgeVersions: ReleaseNotesService.edgeVersions(dto.notes)};
    }
  });
  public readonly notes = computed((): ReleaseNotes | null =>
    this.releaseNotes.hasValue() ? this.releaseNotes.value() : null);
  public readonly isOpen = signal(false);
  // the popup opens by itself only once per page load (e.g.: not again after the admin closed it)
  private autoOpened = false;

  constructor() {
    effect(() => {
      const notes = this.notes();
      if (!notes || this.autoOpened || !ReleaseNotesService.isUnseen(notes)) {
        return;
      }
      this.autoOpened = true;
      untracked(() => this.isOpen.set(true));
    });
  }

  /**
   * A release (or RC) opens once per version. An -edge version keeps its version string for a while,
   * so it opens when a line was added in a newer edge version than the one the admin confirmed (and not newer than the running one).
   */
  public static isUnseen(notes: ReleaseNotes): boolean {
    const version = notes.build.appVersion;
    if (!version || !notes.notes) {
      return false;
    }
    if (!version.includes('-edge')) {
      return notes.seenVersion !== version;
    }
    const seen = notes.seenVersion;
    return notes.edgeVersions.some(v => Utils.compareVersions(v, version) <= 0 &&
      (!seen || Utils.compareVersions(v, seen) > 0));
  }

  /**
   * The edge versions that the lines of the notes were added in.
   */
  public static edgeVersions(markdown: string | null): string[] {
    return [...(markdown ?? '').matchAll(ReleaseNotesService.EdgeTag)].map(m => m[1]);
  }

  /**
   * RELEASE_NOTES.md starts with a comment for its writers and has the empty headings of a release in progress:
   * shows the sections from the first heading on, without the empty ones and the edge version tags of the lines. Null if nothing is left.
   * (No HTML stripping here: the markdown component sanitizes what it renders.)
   */
  public static cleanNotes(markdown: string | null): string | null {
    const sections = (markdown ?? '')
      .replace(ReleaseNotesService.EdgeTag, '')
      .split(/^(?=#{1,6}\s)/m)
      .map(s => s.trim())
      .filter(s => {
        const [first, ...rest] = s.split('\n');
        return /^#{1,6}\s/.test(first) && rest.join('').trim() !== '';
      });
    return sections.length > 0 ? sections.join('\n\n') : null;
  }

  public open(): void {
    this.isOpen.set(true);
  }

  public async close(): Promise<void> {
    this.isOpen.set(false);
    const notes = this.notes();
    if (!notes || notes.seenVersion === notes.build.appVersion) {
      return;
    }
    await this.networkService.postJson('/admin/release-notes/seen');
    this.releaseNotes.set({...notes, seenVersion: notes.build.appVersion});
  }
}
