import NativeDownloads from './NativeWolvyDownloadsModule';
import {
  checkVideo,
  parseDownload,
  parseDownloadEvent,
  parseDownloads,
  toWolvyError,
  type WolvyDownload,
  type WolvyDownloadEvent,
  type WolvyTokenProvider,
  type WolvyVideo,
} from './core';

/** What addListener returns. */
export interface WolvyDownloadSubscription {
  remove(): void;
}

/**
 * The app's offline downloads: a viewer downloads a video and plays it without a connection
 * until its licence ends. The downloads belong to the native side, so they go on when no screen
 * shows them (and on iOS when the app is in the background).
 *
 * ```ts
 * // Renewals need a fresh token that allows downloads when the one kept with the download has expired.
 * WolvyDownloads.tokenProvider = (video) => myServer.viewerToken(video.videoId, { download: true });
 * const sub = WolvyDownloads.addListener((e) => {
 *   if (e.name === 'downloadFailed') showError(e.error.reason);
 *   else refreshList();
 * });
 * await WolvyDownloads.download({ videoId, accountId: 42, viewerToken: tokenWithAllowDownload });
 *
 * // Later, online or not: <WolvyPlayer video={…} /> plays the downloaded copy.
 * ```
 *
 * Wolvy decides who may download: the account turns offline on, your server allows it per
 * viewer (`allow_download` on the viewer token), and only proven apps download (app
 * protection). On Android, declare the download service in AndroidManifest.xml (README).
 * Promises reject with WolvyError; refusals during a download arrive as 'downloadFailed'.
 */
class Downloads {
  /** The quality download() takes when none is named. */
  readonly defaultMaxHeight = 720;

  private readonly videos = new Map<string, WolvyVideo>();
  private readonly listeners = new Set<(event: WolvyDownloadEvent) => void>();
  private provider: WolvyTokenProvider | null = null;
  private subscribed = false;

  /**
   * Asked for a viewer token that allows downloads (`allow_download`) when a renewal needs one
   * and the token kept with the download has expired. Fetch it from your server. Without it, a
   * licence is renewed only while that token is valid, or when the video is played with a token
   * that allows downloads.
   */
  get tokenProvider(): WolvyTokenProvider | null {
    return this.provider;
  }
  set tokenProvider(provider: WolvyTokenProvider | null) {
    this.provider = provider;
    this.subscribe();
    NativeDownloads.setTokenProvider(provider != null);
  }

  /**
   * Downloads the video (or continues it, or renews its licence when it is due): the tallest
   * quality at or under maxHeight (720 by default; 480 at most on an Android phone with software
   * DRM), its audio and captions. The licence comes first, so a refusal costs no bandwidth. The
   * viewer token must allow downloads (`allow_download`).
   */
  async download(
    video: WolvyVideo,
    maxHeight = this.defaultMaxHeight
  ): Promise<void> {
    checkVideo(video);
    this.videos.set(video.videoId, video);
    await this.call(() =>
      NativeDownloads.download(
        video.videoId,
        video.accountId,
        video.viewerToken,
        video.tokenProvider != null,
        maxHeight
      )
    );
  }

  pause(videoId: string): Promise<void> {
    return this.call(() => NativeDownloads.pause(videoId));
  }

  resume(videoId: string): Promise<void> {
    return this.call(() => NativeDownloads.resume(videoId));
  }

  /** Deletes the files and the licence, and tells Wolvy (now or when next online), which frees the viewer's device. */
  remove(videoId: string): Promise<void> {
    return this.call(() => NativeDownloads.remove(videoId));
  }

  removeAll(): Promise<void> {
    return this.call(() => NativeDownloads.removeAll());
  }

  /** Every download, newest first. */
  async list(): Promise<WolvyDownload[]> {
    return parseDownloads(await this.call(() => NativeDownloads.list()));
  }

  async get(videoId: string): Promise<WolvyDownload | null> {
    return parseDownload(await this.call(() => NativeDownloads.get(videoId)));
  }

  /**
   * Sends offline plays, deletes revoked downloads and renews due licences. The SDK also does it
   * at start, when the network comes back and after each play.
   */
  sync(): Promise<void> {
    return this.call(() => NativeDownloads.sync());
  }

  /** Download events: 'downloadProgress' (about once a second), 'downloadState', 'downloadFailed', 'downloadRemoved'. */
  addListener(
    listener: (event: WolvyDownloadEvent) => void
  ): WolvyDownloadSubscription {
    this.subscribe();
    NativeDownloads.listen();
    this.listeners.add(listener);
    return { remove: () => this.listeners.delete(listener) };
  }

  private async call<T>(f: () => Promise<T>): Promise<T> {
    this.subscribe();
    try {
      return await f();
    } catch (e) {
      throw toWolvyError(e);
    }
  }

  private subscribe() {
    if (this.subscribed) return;
    this.subscribed = true;
    NativeDownloads.onDownloadEvent(({ name, data }) => {
      const e = parseDownloadEvent(name, data);
      if (e) for (const l of [...this.listeners]) l(e);
    });
    NativeDownloads.onTokenRequest(
      ({ requestId, videoId, accountId, viewerToken }) => {
        const known = this.videos.get(videoId);
        const provider = known?.tokenProvider ?? this.provider;
        if (!provider) {
          NativeDownloads.resolveViewerToken(requestId, '', '');
          return;
        }
        Promise.resolve()
          .then(() => provider(known ?? { videoId, accountId, viewerToken }))
          .then((token) =>
            NativeDownloads.resolveViewerToken(requestId, token ?? '', '')
          )
          .catch((e: unknown) =>
            NativeDownloads.resolveViewerToken(
              requestId,
              '',
              e instanceof Error ? e.message : String(e) || 'failed'
            )
          );
      }
    );
  }
}

/** The app's downloads. */
export const WolvyDownloads = new Downloads();
