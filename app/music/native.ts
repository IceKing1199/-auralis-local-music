import { App } from "@capacitor/app";
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";

export interface NativeMediaItem {
  fingerprint: string;
  uri: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  duration: number;
  cover?: string;
}

export interface NativeImportFailure {
  name: string;
  reason: string;
}

interface NativeImportResponse {
  items: NativeMediaItem[];
  failed: NativeImportFailure[];
}

export type NativeRemoteCommand =
  | { command: "play" | "pause" | "toggle" | "previous" | "next" }
  | { command: "seekBy"; offset: number }
  | { command: "seekTo"; position: number };

interface AuralisNativePlugin {
  configureAudio(): Promise<void>;
  pickMedia(options: { scope: string }): Promise<NativeImportResponse>;
  deleteMedia(options: { uri: string }): Promise<void>;
  resolveMedia(options: { uri: string }): Promise<{ uri: string }>;
  updateNowPlaying(options: {
    title: string;
    artist: string;
    album: string;
    duration: number;
    artwork?: string;
  }): Promise<void>;
  updatePlayback(options: {
    isPlaying: boolean;
    position: number;
    duration: number;
  }): Promise<void>;
  clearNowPlaying(): Promise<void>;
  addListener(
    eventName: "remoteCommand",
    listener: (event: NativeRemoteCommand) => void,
  ): Promise<PluginListenerHandle>;
}

const AuralisNative = registerPlugin<AuralisNativePlugin>("AuralisNative");

export const isNativeIOS =
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";

export async function configureNativeAudio() {
  if (!isNativeIOS) return;
  await AuralisNative.configureAudio();
}

export async function pickNativeMedia(scope: string) {
  if (!isNativeIOS) return { items: [], failed: [] } satisfies NativeImportResponse;
  return AuralisNative.pickMedia({ scope });
}

export async function nativeMediaSource(uri: string) {
  if (!isNativeIOS) return uri;
  const resolved = await AuralisNative.resolveMedia({ uri });
  return Capacitor.convertFileSrc(resolved.uri);
}

export async function deleteNativeMedia(uri?: string) {
  if (!isNativeIOS || !uri) return;
  await AuralisNative.deleteMedia({ uri });
}

export async function updateNativeNowPlaying(options: {
  title: string;
  artist: string;
  album: string;
  duration: number;
  artwork?: string;
}) {
  if (!isNativeIOS) return;
  await AuralisNative.updateNowPlaying(options);
}

export async function updateNativePlayback(options: {
  isPlaying: boolean;
  position: number;
  duration: number;
}) {
  if (!isNativeIOS) return;
  await AuralisNative.updatePlayback(options);
}

export async function clearNativeNowPlaying() {
  if (!isNativeIOS) return;
  await AuralisNative.clearNowPlaying();
}

export async function listenForNativeRemoteCommands(
  listener: (event: NativeRemoteCommand) => void,
) {
  if (!isNativeIOS) return () => undefined;
  const handle = await AuralisNative.addListener("remoteCommand", listener);
  return () => {
    void handle.remove();
  };
}

export async function listenForNativeBackground(onBackground: () => void) {
  if (!isNativeIOS) return () => undefined;
  const handle = await App.addListener("appStateChange", ({ isActive }) => {
    if (!isActive) onBackground();
  });
  return () => {
    void handle.remove();
  };
}
