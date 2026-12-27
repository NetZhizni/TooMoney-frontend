/** Whether the page can show the camera itself: not over plain http, nor in some in-app browsers. */
export function cameraSupported(): boolean {
  return !!navigator.mediaDevices?.getUserMedia
}
