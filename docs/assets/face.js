/**
 * Compatibility shim — Face SDK v1.2.
 * Prefer face-sdk.js + face-themes.js. CompanionFace remains the public constructor.
 */
(function (global) {
  if (!global.KayockFaceSDK) {
    console.error("Load face-sdk.js before face.js");
    return;
  }
  // Themes may already be registered via face-themes.js
  if (!global.CompanionFace) {
    global.CompanionFace = global.KayockFaceSDK.FaceHost;
  }
  if (!global.COMPANION_EMOTIONS) {
    global.COMPANION_EMOTIONS = Object.keys(global.KayockFaceSDK.EMOTIONS);
  }
})(window);
