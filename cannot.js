// What a player reads where the browser or the device can't draw the game: what helps there, in one sentence. Pure JS (no DOM).
// It goes by the kind of device and by what is missing, never by a version in the browser's name: those are frozen in many browsers.

/** `ua`, `touch`: navigator.userAgent and navigator.maxTouchPoints. `none`: the browser has no WebGPU at all; else it has it and finds nothing to draw with. */
export function cannotDraw({ ua = '', touch = 0, none = true } = {}) {
  // An iPad calls itself a Mac, and no Mac has a screen to touch. A Quest calls itself Linux, or Android.
  const mac = /Macintosh/.test(ua), ipad = /iPad/.test(ua) || (mac && touch > 1), iphone = /iPhone|iPod/.test(ua), android = /Android/.test(ua);
  const headset = /Quest|OculusBrowser/.test(ua), chromebook = /CrOS/.test(ua);
  if (!none) {
    if (ipad || iphone || android || headset) return `This device can’t run the game yet: open this page on ${headset ? 'a computer.' : 'a newer one, or on a computer.'}`;
    const linux = /Linux/.test(ua) ? ' On Linux, Chrome may also need this: open chrome://flags, set “Unsafe WebGPU Support” and “Vulkan” to Enabled, and start it again.' : '';
    // On these two the driver comes with the system.
    const last = mac ? 'macOS' : chromebook ? 'ChromeOS' : 'the graphics driver';
    return `Your browser finds no graphics card that it may use: turn on hardware acceleration (also called graphics acceleration) in its settings and start it again.${linux} If that doesn’t help, bring ${last} up to date.`;
  }
  // Every browser there draws with the system's own engine, so another one doesn't help.
  if (ipad || iphone) return `This game needs ${ipad ? 'iPadOS' : 'iOS'} 26 or newer: look under Settings, General, Software Update, and if it isn’t offered there, this device can’t run the game yet.`;
  if (headset) return 'This browser can’t draw the game yet: bring the headset up to date, or open this page on a computer.';
  if (android) return 'This browser can’t draw the game yet: open this page in the newest Chrome.';
  if (chromebook) return 'This browser has no WebGPU, which the game needs: bring ChromeOS up to date, or open this page on another computer.';
  return `This browser has no WebGPU, which the game needs: open this page in a current Chrome or Edge${mac ? ', or in Safari on macOS 26 or newer.' : /Windows/.test(ua) ? ', on Windows 10 or newer.' : '.'}`;
}
