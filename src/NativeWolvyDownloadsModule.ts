import {
  TurboModuleRegistry,
  type CodegenTypes,
  type TurboModule,
} from 'react-native';

/** One download event: its name and its data as JSON. */
export type DownloadEventPayload = {
  name: string;
  data: string;
};

/**
 * A renewal needs a fresh viewer token: answer with resolveViewerToken(requestId, …). The token
 * kept with the download stays on the native side.
 */
export type DownloadTokenRequestPayload = {
  requestId: CodegenTypes.Int32;
  videoId: string;
  accountId: CodegenTypes.Double;
};

/**
 * The app's offline downloads (the core's WolvyDownloads). Getters answer JSON strings.
 * Promises reject with the web Player API's error codes, and the reason in userInfo.
 *
 * Token providers stay in JavaScript. hasTokenProvider (download) and enabled
 * (setTokenProvider) say whether JavaScript has any (WolvyDownloads.tokenProvider or a video's):
 * while it does, the core asks this module, which asks JavaScript with the video id.
 */
export interface Spec extends TurboModule {
  download(
    videoId: string,
    accountId: number,
    viewerToken: string,
    hasTokenProvider: boolean,
    maxHeight: number
  ): Promise<void>;
  pause(videoId: string): Promise<void>;
  resume(videoId: string): Promise<void>;
  remove(videoId: string): Promise<void>;
  removeAll(): Promise<void>;
  /** A JSON array, newest first. */
  list(): Promise<string>;
  /** A JSON object, or 'null'. */
  get(videoId: string): Promise<string>;
  sync(): Promise<void>;
  /** Opens the downloads, so their events start (apps that only stream never open them). */
  listen(): void;
  /** Whether the downloads may ask JavaScript for a token (onTokenRequest): JavaScript has a provider. */
  setTokenProvider(enabled: boolean): void;
  /** The answer to an onTokenRequest: a token, or '' with an error message. */
  resolveViewerToken(requestId: number, token: string, error: string): void;

  readonly onDownloadEvent: CodegenTypes.EventEmitter<DownloadEventPayload>;
  readonly onTokenRequest: CodegenTypes.EventEmitter<DownloadTokenRequestPayload>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('WolvyDownloadsModule');
