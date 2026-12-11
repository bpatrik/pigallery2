import * as path from 'node:path';
import * as fs from 'node:fs';
import {PrivateConfigClass} from '../common/config/private/PrivateConfigClass';

export class ProjectPathClass {
  // set by reset(), which the constructor calls
  public Root!: string;
  public ImageFolder!: string;
  public TempFolder!: string;
  public TranscodedFolder!: string;
  public FacesFolder!: string;
  public FrontendFolder!: string;
  public ExtensionFolder!: string;
  public DBFolder!: string;
  private cfg!: PrivateConfigClass;

  init(cfg: PrivateConfigClass) {
    this.cfg = cfg;
    this.reset();
  }

  public normalizeRelative(pathStr: string): string {
    return path.join(pathStr, path.sep);
  }

  /**
   * Normalises a path from a request, relative to ImageFolder. Null if it would point outside of it.
   */
  public normalizeRequestPath(pathStr: string | undefined): string | null {
    const p = path.normalize(pathStr || path.sep);
    // normalize() resolves inner '..' segments, only a leading one can escape the base folder
    if (p === '..' || p.startsWith('..' + path.sep)) {
      return null;
    }
    return p;
  }

  public getAbsolutePath(pathStr: string): string {
    return path.isAbsolute(pathStr) ? pathStr : path.join(this.Root, pathStr);
  }

  public getRelativePathToImages(pathStr: string): string {
    return path.relative(this.ImageFolder, pathStr);
  }

  /**
   * Checks if pathStr (absolute or relative to ImageFolder) stays inside ImageFolder.
   * Pure string check, no disk access.
   */
  public isInsideImageFolder(pathStr: string): boolean {
    const rel = path.relative(this.ImageFolder, path.resolve(this.ImageFolder, pathStr));
    return !(rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel));
  }

  /**
   * Resolves a path from a request (relative to ImageFolder, even with a leading '/') to an absolute path.
   * Returns null if it would point outside of ImageFolder. Pure string check, no disk access.
   * Use it wherever a request path reaches the disk: the check sits next to the use,
   * so it also holds for callers that skip AuthenticationMWs.normalizePathParam (and CodeQL can see it).
   */
  public resolveInImageFolder(relativePath: string): string | null {
    return this.resolveInside(this.ImageFolder, relativePath);
  }

  /**
   * Resolves `relativePath` (e.g. from a request; a leading '/' is still relative) inside `root` to an absolute path.
   * Returns null if it would point outside of `root` (e.g. with '..'). `root` itself is inside.
   * Pure string check, no disk access: a symlink inside `root` may still point elsewhere.
   */
  public resolveInside(root: string, relativePath: string): string | null {
    const absoluteRoot = path.resolve(root);
    const absolute = path.resolve(path.join(absoluteRoot, relativePath || ''));
    if (absolute === absoluteRoot) {
      return absoluteRoot;
    }
    if (!absolute.startsWith(absoluteRoot.endsWith(path.sep) ? absoluteRoot : absoluteRoot + path.sep)) {
      return null;
    }
    return absolute;
  }

  reset(): void {
    this.Root = path.join(__dirname, '/../../');
    this.FrontendFolder = path.join(this.Root, 'dist');
    this.ImageFolder = this.getAbsolutePath(this.cfg.Media.folder);
    this.TempFolder = this.getAbsolutePath(this.cfg.Media.tempFolder);
    this.TranscodedFolder = path.join(this.TempFolder, 'tc');
    this.FacesFolder = path.join(this.TempFolder, 'f');
    this.DBFolder = this.getAbsolutePath(this.cfg.Database.dbFolder);
    this.ExtensionFolder = this.getAbsolutePath(this.cfg.Extensions.folder);

    // create the thumbnail folder if it does not exist
    if (!fs.existsSync(this.TempFolder)) {
      fs.mkdirSync(this.TempFolder);
    }
  }
}

export const ProjectPath = new ProjectPathClass();
