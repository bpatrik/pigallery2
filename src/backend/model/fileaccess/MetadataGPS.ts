/**
 * Parses the text forms of GPS coordinates in the metadata of photos and videos.
 */
export class MetadataGPS {

  /**
   * Parses a coordinate of the XMP exif namespace: degrees and decimal minutes, e.g. `47,29.3N`.
   */
  public static xmpExifGpsCoordinateToDecimalDegrees(text: string): number | undefined {
    if (!text || typeof text !== 'string') {
      return undefined;
    }
    const parts = text.match(/^([0-9]+),([0-9.]+)([EWNS])$/);
    if (!parts) {
      return undefined;
    }
    const degrees: number = parseInt(parts[1], 10);
    const minutes: number = parseFloat(parts[2]);
    const sign = (parts[3] === 'N' || parts[3] === 'E') ? 1 : -1;
    const ret = sign * (degrees + (minutes / 60.0));
    return Number.isFinite(ret) ? ret : undefined;
  }

  /**
   * Parses the decimal degrees form of an ISO 6709 position, e.g. `+47.4883+019.0366/`.
   * Whatever follows the longitude (altitude, CRS, place name) is ignored.
   */
  public static parseISO6709(text: string | undefined): { latitude: number; longitude: number } | undefined {
    if (!text) {
      return undefined;
    }
    // the forms with minutes (DDMM.M) or seconds (DDMMSS.S) have more integer digits and don't match
    const parts = text.match(/^([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)(?![\d.])/);
    if (!parts) {
      return undefined;
    }
    const latitude = parseFloat(parts[1]);
    const longitude = parseFloat(parts[2]);
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      return undefined;
    }
    return {latitude, longitude};
  }
}
