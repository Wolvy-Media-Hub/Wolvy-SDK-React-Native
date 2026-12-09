import NativeDownloads from './NativeWolvyDownloadsModule';
import {
  checkMaxHeight,
  checkVideo,
  checkVideoId,
  DownloadTokenProviders,
  errorMessage,
  parseDownload,
  parseDownloadEvent,
  parseDownloads,
  tokenAnswer,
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

  /** The token providers (the global one and the videos'): no tokens are kept here. */
  private readonly providers = new DownloadTokenProviders();
  private readonly listeners = new Set<(event: WolvyDownloadEvent) => void>();
  private subscribed = false;

  /**
   * Asked for a viewer token that allows downloads (`allow_download`) when a renewal needs one
   * and the token kept with the download has expired. Fetch it from your server. Without it, a
   * licence is renewed only while that token is valid, or when the video is played with a token
   * that allows downloads.
   */
  get tokenProvider(): WolvyTokenProvider | null {
    return this.providers.global;
  }
  set tokenProvider(provider: WolvyTokenProvider | null) {
    this.providers.global = provider ?? null;
    this.subscribe();
    this.tellNative();
  }

  /**
   * Downloads the video (or continues it, or renews its licence when it is due): the tallest
   * quality at or under maxHeight (720 by default; 480 at most on an Android phone with software
   * DRM), its audio and captions. The licence is asked for first, so a refused download uses no
   * bandwidth. The viewer token must allow downloads (`allow_download`).
   */
  async download(
    video: WolvyVideo,
    maxHeight = this.defaultMaxHeight
  ): Promise<void> {
    checkVideo(video);
    checkMaxHeight(maxHeight);
    this.providers.track(video);
    // The video's own provider stays here: the native side asks JavaScript while there is any.
    await this.call(() =>
      NativeDownloads.download(
        video.videoId,
        video.accountId,
        video.viewerToken,
        this.providers.any,
        maxHeight
      )
    );
  }

  async pause(videoId: string): Promise<void> {
    checkVideoId(videoId);
    return this.call(() => NativeDownloads.pause(videoId));
  }

  async resume(videoId: string): Promise<void> {
    checkVideoId(videoId);
    return this.call(() => NativeDownloads.resume(videoId));
  }

  /** Deletes the files and the licence, and tells Wolvy (now or when next online), which frees the viewer's device. */
  async remove(videoId: string): Promise<void> {
    checkVideoId(videoId);
    const had = this.providers.any;
    this.providers.forget(videoId);
    if (had && !this.providers.any) this.tellNative();
    return this.call(() => NativeDownloads.remove(videoId));
  }

  async removeAll(): Promise<void> {
    const had = this.providers.any;
    this.providers.forgetAll();
    if (had && !this.providers.any) this.tellNative();
    return this.call(() => NativeDownloads.removeAll());
  }

  /** Every download, newest first. */
  async list(): Promise<WolvyDownload[]> {
    return parseDownloads(await this.call(() => NativeDownloads.list()));
  }

  async get(videoId: string): Promise<WolvyDownload | null> {
    checkVideoId(videoId);
    return parseDownload(await this.call(() => NativeDownloads.get(videoId)));
  }

  /**
   * Sends offline plays, deletes revoked downloads and renews due licences. The SDK also does it
   * when the app starts, when the network comes back and after each play.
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

  /** Whether the native side may ask JavaScript for tokens: while there is any provider. */
  private tellNative() {
    try {
      NativeDownloads.setTokenProvider(this.providers.any);
    } catch {
      // The next download() tells it again.
    }
  }

  private subscribe() {
    if (this.subscribed) return;
    this.subscribed = true;
    NativeDownloads.onDownloadEvent(({ name, data }) => {
      const e = parseDownloadEvent(name, data);
      if (e) for (const l of [...this.listeners]) l(e);
    });
    NativeDownloads.onTokenRequest(({ requestId, videoId, accountId }) => {
      const ask = this.providers.forRenewal(videoId, accountId);
      if (!ask) {
        NativeDownloads.resolveViewerToken(requestId, '', '');
        return;
      }
      // Only a string reaches the native side: it trusts what JavaScript gives it.
      Promise.resolve()
        .then(() => ask.provider(ask.video))
        .then(
          (token) => tokenAnswer(token),
          (e: unknown) => ({ token: '', error: errorMessage(e) })
        )
        .then(({ token, error }) =>
          NativeDownloads.resolveViewerToken(requestId, token, error)
        );
    });
  }
}

/** The app's downloads. */
export const WolvyDownloads = new Downloads();
