/** Opens the microphone and camera, and says in plain words why it did not work. */
export function mediaProblem(err: unknown, device: 'microphone' | 'camera'): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return `The ${device} is not allowed. Allow it for this site in the browser settings.`;
  if (name === 'NotFoundError') return `No ${device} was found.`;
  return `The ${device} could not be opened. Another app may be using it.`;
}
export const openMicrophone = (deviceId?: string) => navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
export const openCamera = (back: boolean) =>
  navigator.mediaDevices.getUserMedia({ video: { facingMode: back ? 'environment' : 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } } });
