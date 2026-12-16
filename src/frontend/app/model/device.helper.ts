export class DeviceHelper {

  // Phones and tablets: the primary input is a finger, not a mouse or touchpad.
  static isTouchDevice(): boolean {
    return window.matchMedia('(pointer: coarse)').matches;
  }

  // Device pixels per CSS pixel: 1 on a plain screen, 2-3 on most phones; the zoom of the browser changes it too.
  static pixelRatio(): number {
    return window.devicePixelRatio || 1;
  }
}
