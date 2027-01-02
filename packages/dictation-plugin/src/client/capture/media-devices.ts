/**
 * The only file that touches `navigator.mediaDevices` (allowlisted in
 * `secure-context-scan.test.ts`): it is undefined on plain-http LAN pages, so
 * callers ask `hasMicrophoneApi()` first. See change: add-dictation-plugin.
 */
export const hasMicrophoneApi = (): boolean => typeof navigator.mediaDevices?.getUserMedia === "function";

export const openMicrophone = (audio: MediaTrackConstraints): Promise<MediaStream> => navigator.mediaDevices.getUserMedia({ audio });
