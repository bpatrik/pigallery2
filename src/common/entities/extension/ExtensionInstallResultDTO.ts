export interface ExtensionInstallResultDTO {
  success: boolean;
  /**
   * Set if the extension doesn't support the app version, so it is installed but not loaded.
   */
  appVersionMismatch?: {
    /**
     * The app versions the extension supports (engines.pigallery2 of its package.json).
     */
    range: string;
    appVersion: string;
  };
}
