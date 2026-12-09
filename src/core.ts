// Types and pure logic of the React Native SDK (no 'react-native' import: unit-tested).

/** Gets a fresh viewer token from **your server** (never signed in the app). */
export type WolvyTokenProvider = (video: WolvyVideo) => Promise<string | null>;

/** The three values a playback needs, the same ones the embed URL and the deep link carry. */
export interface WolvyVideo {
  videoId: string;
  accountId: number;
  /** Signed on your server. Keep it short-lived and give a tokenProvider. */
  viewerToken: string;
  /** Asked for a fresh token when the one the player has expires within a minute, and once more if Wolvy refuses it. */
  tokenProvider?: WolvyTokenProvider;
}

export type WolvyErrorCode =
  | 'network_error'
  | 'playback_error'
  | 'device_not_supported'
  | 'not_ready'
  | 'invalid_argument'
  | 'destroyed'
  | 'failed';

export const WOLVY_ERROR_CODES: readonly WolvyErrorCode[] = [
  'network_error',
  'playback_error',
  'device_not_supported',
  'not_ready',
  'invalid_argument',
  'destroyed',
  'failed',
];

/** An error from the player: one of the web Player API's codes, and a reason (the server's code or the device's). */
export class WolvyError extends Error {
  readonly code: WolvyErrorCode;
  readonly reason: string | null;
  constructor(
    code: WolvyErrorCode,
    message: string,
    reason: string | null = null
  ) {
    super(message);
    this.name = 'WolvyError';
    this.code = code;
    this.reason = reason;
  }
}

export function errorCode(value: unknown): WolvyErrorCode {
  return WOLVY_ERROR_CODES.includes(value as WolvyErrorCode)
    ? (value as WolvyErrorCode)
    : 'failed';
}

/** A rejection from the native module (code, message, userInfo.reason) as a WolvyError. */
export function toWolvyError(e: unknown): WolvyError {
  if (e instanceof WolvyError) return e;
  const err = (e ?? {}) as {
    code?: unknown;
    message?: unknown;
    userInfo?: { reason?: unknown } | null;
  };
  const reason =
    typeof err.userInfo?.reason === 'string' ? err.userInfo.reason : null;
  return new WolvyError(
    errorCode(err.code),
    typeof err.message === 'string' ? err.message : 'The player failed.',
    reason
  );
}

export interface WolvyState {
  currentTime: number;
  duration: number;
  paused: boolean;
  muted: boolean;
  volume: number;
  playbackRate: number;
  /** The app proved itself to Wolvy for this video (app protection): it plays like Wolvy Player. */
  attested: boolean;
}

/** A state from the native side (an older one sends no attested). */
export function toState(d: Record<string, unknown>): WolvyState {
  const n = (v: unknown, fallback = 0) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return {
    currentTime: n(d.currentTime),
    duration: n(d.duration),
    paused: d.paused === true,
    muted: d.muted === true,
    volume: n(d.volume, 1),
    playbackRate: n(d.playbackRate, 1),
    attested: d.attested === true,
  };
}
/** selected: the picked height, or null for automatic; playing: the height on screen. */
export interface WolvyQualities {
  available: number[];
  selected: number | null;
  playing: number | null;
}
export interface WolvyCaptionTrack {
  language: string;
  label: string;
}
export interface WolvyCaptions {
  available: WolvyCaptionTrack[];
  active: string | null;
}
/** Seconds actually played, each counted once: the same numbers as the web player. */
export interface WolvyProgress {
  percent: number;
  seconds: number;
  duration: number;
}
export interface WolvyVideoInfo {
  chapters: { start: number; end: number; title: string }[];
  moments: { timestamp: number; label: string }[];
  viewerId: string | null;
  /** The account's player colour as 0xAARRGGBB, a positive number (0xff1e88e5 for #1E88E5) on Android and iOS alike, or null. */
  playerColor: number | null;
  poster: string | null;
}

/** Every event, with the web Player API's names and data. */
export type WolvyEvent =
  | { name: 'ready'; state: WolvyState }
  | { name: 'play'; currentTime: number }
  | { name: 'pause'; currentTime: number }
  | { name: 'ended' }
  | { name: 'seeked'; currentTime: number }
  | { name: 'timeupdate'; currentTime: number; duration: number }
  | { name: 'progress'; progress: WolvyProgress }
  | { name: 'volumechange'; volume: number; muted: boolean }
  | { name: 'ratechange'; playbackRate: number }
  | { name: 'qualitychange'; qualities: WolvyQualities }
  | { name: 'captionschange'; active: string | null }
  | { name: 'fullscreenchange'; fullscreen: boolean }
  | { name: 'error'; error: WolvyError }
  | { name: 'captioncue'; text: string | null }
  | { name: 'screencapturechange'; captured: boolean };

const num = (v: unknown, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/** Reads one native event (its name and its data as JSON). Null for an unknown name or bad JSON. */
export function parseEvent(name: string, json: string): WolvyEvent | null {
  let d: Record<string, unknown>;
  try {
    d = (JSON.parse(json) ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (name) {
    case 'ready':
      return { name, state: toState(d) };
    case 'play':
    case 'pause':
    case 'seeked':
      return { name, currentTime: num(d.currentTime) };
    case 'ended':
      return { name };
    case 'timeupdate':
      return {
        name,
        currentTime: num(d.currentTime),
        duration: num(d.duration),
      };
    case 'progress':
      return {
        name,
        progress: {
          percent: num(d.percent),
          seconds: num(d.seconds),
          duration: num(d.duration),
        },
      };
    case 'volumechange':
      return { name, volume: num(d.volume), muted: d.muted === true };
    case 'ratechange':
      return { name, playbackRate: num(d.playbackRate, 1) };
    case 'qualitychange':
      return { name, qualities: d as unknown as WolvyQualities };
    case 'captionschange':
      return { name, active: typeof d.active === 'string' ? d.active : null };
    case 'fullscreenchange':
      return { name, fullscreen: d.fullscreen === true };
    case 'error':
      return {
        name,
        error: new WolvyError(
          errorCode(d.code),
          typeof d.message === 'string' ? d.message : '',
          typeof d.reason === 'string' ? d.reason : null
        ),
      };
    case 'captioncue':
      return { name, text: typeof d.text === 'string' ? d.text : null };
    case 'screencapturechange':
      return { name, captured: d.captured === true };
  }
  return null;
}

/** A video id: 1 to 64 letters, digits, "-" or "_". Throws WolvyError('invalid_argument') otherwise. */
export function checkVideoId(videoId: unknown): string {
  // The type first: a regular expression would read undefined as "undefined".
  if (typeof videoId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(videoId)) {
    throw new WolvyError(
      'invalid_argument',
      'videoId must be 1 to 64 letters, digits, "-" or "_".'
    );
  }
  return videoId;
}

/**
 * Throws WolvyError('invalid_argument') when a value is not usable. Checks the types too: the
 * native side trusts what JavaScript gives it.
 */
export function checkVideo(v: WolvyVideo): WolvyVideo {
  if (v == null || typeof v !== 'object') {
    throw new WolvyError(
      'invalid_argument',
      'video must be an object with videoId, accountId and viewerToken.'
    );
  }
  checkVideoId(v.videoId);
  // A safe integer: larger numbers lose digits on their way to the native side.
  if (!Number.isSafeInteger(v.accountId) || v.accountId <= 0) {
    throw new WolvyError(
      'invalid_argument',
      'accountId must be a positive whole number.'
    );
  }
  if (typeof v.viewerToken !== 'string' || v.viewerToken.trim() === '') {
    throw new WolvyError(
      'invalid_argument',
      'viewerToken is required: sign it on your server.'
    );
  }
  if (v.tokenProvider != null && typeof v.tokenProvider !== 'function') {
    throw new WolvyError(
      'invalid_argument',
      'tokenProvider must be a function.'
    );
  }
  return v;
}

/** maxHeight for a download: a finite number (the native side checks its range). */
export function checkMaxHeight(maxHeight: unknown): number {
  if (typeof maxHeight !== 'number' || !Number.isFinite(maxHeight)) {
    throw new WolvyError('invalid_argument', 'maxHeight must be a number.');
  }
  return maxHeight;
}

/** An error's message for the native side: never empty, so it is never read as "no error". */
export function errorMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  return typeof m === 'string' && m !== '' ? m : 'The token provider failed.';
}

/**
 * What a token provider gave, as the native side takes it: a token, or '' and an error message.
 * null, undefined and '' mean no token; anything else that is not a string is an error.
 */
export function tokenAnswer(value: unknown): { token: string; error: string } {
  if (value == null || value === '') return { token: '', error: '' };
  if (typeof value === 'string') return { token: value, error: '' };
  return {
    token: '',
    error: `The token provider gave a ${typeof value}, not a string.`,
  };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Standard or URL-safe base64, padding optional, to text. Null when it is not base64. */
/* eslint-disable no-bitwise */
export function decodeBase64(input: string): string | null {
  const s = input
    .trim()
    .replace(/[=]+$/, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  if (s === '' || s.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(s)) return null;
  let bits = 0;
  let buffer = 0;
  let out = '';
  for (const c of s) {
    buffer = (buffer << 6) | B64.indexOf(c);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return out;
}
/* eslint-enable no-bitwise */

/**
 * Reads the three values from the embed_url that POST /v1/videos/{id}/playback-tokens returns:
 * https://embed.wolvy.stream/{videoId}/{base64 accountId}?vt=…
 * Throws WolvyError('invalid_argument') for anything else.
 */
export function videoFromEmbedUrl(
  url: string,
  tokenProvider?: WolvyTokenProvider
): WolvyVideo {
  const m = /^https?:\/\/[^/]+\/([^/?#]+)\/([^/?#]+)\/?\?(.*)$/.exec(
    url.trim()
  );
  const vt = m ? new RegExp('(?:^|&)vt=([^&#]*)').exec(m[3] ?? '') : null;
  if (!m || !vt || !vt[1]) {
    throw new WolvyError(
      'invalid_argument',
      'Expected https://embed.wolvy.stream/{videoId}/{base64 accountId}?vt=…'
    );
  }
  const account = Number(decodeBase64(unescapeUrlPart(m[2] ?? '')) ?? NaN);
  if (!Number.isSafeInteger(account) || account <= 0) {
    throw new WolvyError(
      'invalid_argument',
      'The second part of the path is not a base64 account id.'
    );
  }
  return checkVideo({
    videoId: unescapeUrlPart(m[1] ?? ''),
    accountId: account,
    viewerToken: unescapeUrlPart(vt[1]),
    tokenProvider,
  });
}

/** decodeURIComponent, with a WolvyError('invalid_argument') for a broken %-escape, not a URIError. */
function unescapeUrlPart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new WolvyError(
      'invalid_argument',
      'The embed URL has a broken %-escape.'
    );
  }
}

/**
 * A player asks for a fresh token for `videoId`: asks the loaded video's tokenProvider. `ref`
 * holds the loaded video. A request for another video (one that load() replaced) gets an
 * error, never this video's token. The fresh token goes to the native player only: it is not
 * kept here. Gives the token, or '' and an error message.
 */
export async function answerTokenRequest(
  videoId: string,
  ref: { readonly current: WolvyVideo | undefined }
): Promise<{ token: string; error: string }> {
  const v = ref.current;
  if (v && v.videoId !== videoId) {
    return { token: '', error: 'The video changed.' };
  }
  const provider = v?.tokenProvider;
  if (!v || typeof provider !== 'function') {
    return { token: '', error: 'No token provider.' };
  }
  try {
    return tokenAnswer(await provider(v));
  } catch (err) {
    return { token: '', error: errorMessage(err) };
  }
}

/** The internal event a player's native view sends once it exists: never passed to the app. */
export const VIEW_MOUNTED_EVENT = 'viewmounted';

/** A command waiting for its native view. */
type Waiter = { go: () => void; fail: (error: WolvyError) => void };

/**
 * Holds a player's commands until its native view exists. React runs the effects of a render
 * (the `video` prop's, and a parent screen's that calls ref.load()) before React Native has made
 * that render's native views, so a command sent at once would find no view. The native view
 * says when it exists (open()); until then commands wait here and then go in the order given.
 * If that word does not come within `limitMs`, they go anyway and the native side answers as it
 * can. A component that goes away fails the waiting commands with `destroyed` (detach()).
 */
export class ViewGate {
  private readonly limitMs: number;
  private isOpen = false;
  private waiting: Waiter[] = [];
  private limit: ReturnType<typeof setTimeout> | null = null;
  private closing: ReturnType<typeof setTimeout> | null = null;

  constructor(limitMs = 3000) {
    this.limitMs = limitMs;
  }

  /** Whether the native view exists. */
  get opened(): boolean {
    return this.isOpen;
  }

  /** Resolves once the native view exists: at once when it does already. */
  wait(): Promise<void> {
    if (this.isOpen) return Promise.resolve();
    return new Promise((go, fail) => {
      this.waiting.push({ go, fail });
      this.limit ??= setTimeout(() => this.open(), this.limitMs);
    });
  }

  /** The native view exists: the waiting commands go, in order, and later ones at once. */
  open(): void {
    this.isOpen = true;
    this.settle((w) => w.go());
  }

  /** The component is mounted (again): a detach() still pending is called off. */
  attach(): void {
    if (this.closing != null) clearTimeout(this.closing);
    this.closing = null;
  }

  /**
   * The component's effects were cleaned up. In development, React's StrictMode runs them again
   * at once (attach()); only when it does not, the waiting commands fail with `destroyed`.
   */
  detach(): void {
    this.closing ??= setTimeout(() => {
      this.closing = null;
      const error = new WolvyError(
        'destroyed',
        'The player was removed before its view was ready.'
      );
      this.settle((w) => w.fail(error));
    }, 0);
  }

  private settle(f: (w: Waiter) => void) {
    if (this.limit != null) clearTimeout(this.limit);
    this.limit = null;
    const waiting = this.waiting;
    this.waiting = [];
    for (const w of waiting) f(w);
  }
}

/**
 * The download token providers: WolvyDownloads.tokenProvider and those that downloads were
 * started with, by video id. Keeps only what a renewal needs to ask a provider (the video id,
 * the account id and the provider), never a token. The native side asks JavaScript with the
 * video id while `any` is true; the providers themselves stay here.
 */
export class DownloadTokenProviders {
  /** WolvyDownloads.tokenProvider: for the videos without their own. */
  global: WolvyTokenProvider | null = null;

  private readonly videos = new Map<
    string,
    { accountId: number; tokenProvider: WolvyTokenProvider }
  >();

  /** Keeps the video's own provider, or forgets an earlier one when it has none. */
  track(video: WolvyVideo): void {
    if (video.tokenProvider) {
      this.videos.set(video.videoId, {
        accountId: video.accountId,
        tokenProvider: video.tokenProvider,
      });
    } else {
      this.videos.delete(video.videoId);
    }
  }

  forget(videoId: string): void {
    this.videos.delete(videoId);
  }

  forgetAll(): void {
    this.videos.clear();
  }

  /** How many videos have their own provider. */
  get size(): number {
    return this.videos.size;
  }

  /** Whether there is any provider (the global one or a video's): then the native side asks. */
  get any(): boolean {
    return this.global != null || this.videos.size > 0;
  }

  /**
   * A renewal of `videoId` needs a token: the video's own provider, else the global one, and the
   * video to give it. Its viewerToken is a placeholder ('-'): the token kept with the download
   * stays on the native side. Null when there is no provider.
   */
  forRenewal(
    videoId: string,
    accountId: number
  ): { provider: WolvyTokenProvider; video: WolvyVideo } | null {
    const known = this.videos.get(videoId);
    const provider = known?.tokenProvider ?? this.global;
    if (!provider) return null;
    const account =
      Number.isSafeInteger(accountId) && accountId > 0
        ? accountId
        : (known?.accountId ?? accountId);
    return {
      provider,
      video: { videoId, accountId: account, viewerToken: '-' },
    };
  }
}

/** The speeds the player offers: the only values setPlaybackRate accepts. */
export const WOLVY_PLAYBACK_RATES: readonly number[] = [
  0.5, 0.75, 1, 1.25, 1.5, 2,
];

// Offline downloads

/** Where a download stands: the name every Wolvy SDK uses. */
export type WolvyDownloadState =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'downloaded'
  | 'expired'
  | 'revoked'
  | 'failed';

export const WOLVY_DOWNLOAD_STATES: readonly WolvyDownloadState[] = [
  'queued',
  'downloading',
  'paused',
  'downloaded',
  'expired',
  'revoked',
  'failed',
];

/** One downloaded (or downloading) video, as WolvyDownloads.list() and the download events give it. */
export interface WolvyDownload {
  videoId: string;
  accountId: number;
  /** The video's title, when Wolvy gave one. */
  title: string | null;
  state: WolvyDownloadState;
  /** 0 to 100. */
  percent: number;
  /** Bytes on the phone so far. */
  bytes: number;
  /** The height of the downloaded quality (e.g. 720), once chosen. */
  height: number | null;
  /**
   * When the licence ends unless it is renewed (Unix seconds). The SDK renews it by itself while
   * the phone is online. Null before the licence is fetched.
   */
  expiresAt: number | null;
  /** For 'failed' and 'revoked': why. */
  error: WolvyError | null;
}

/** Download events, with the names every Wolvy SDK uses. */
export type WolvyDownloadEvent =
  /** About once a second while a download runs. */
  | { name: 'downloadProgress'; download: WolvyDownload }
  /** The state changed, or the licence was renewed (expiresAt moved). */
  | { name: 'downloadState'; download: WolvyDownload }
  /** It failed or was revoked; error.reason says why. */
  | { name: 'downloadFailed'; download: WolvyDownload; error: WolvyError }
  /** remove() finished: the files and the licence are gone. */
  | { name: 'downloadRemoved'; videoId: string };

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function toError(v: unknown): WolvyError | null {
  if (v == null || typeof v !== 'object') return null;
  const e = v as Record<string, unknown>;
  return new WolvyError(errorCode(e.code), str(e.message) ?? '', str(e.reason));
}

/** Reads one download as the native side sends it. An unknown state reads as 'failed'. */
export function toDownload(d: Record<string, unknown>): WolvyDownload {
  const state = WOLVY_DOWNLOAD_STATES.includes(d.state as WolvyDownloadState)
    ? (d.state as WolvyDownloadState)
    : 'failed';
  const opt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  return {
    videoId: str(d.videoId) ?? '',
    accountId: num(d.accountId),
    title: str(d.title),
    state,
    percent: num(d.percent),
    bytes: num(d.bytes),
    height: opt(d.height),
    expiresAt: opt(d.expiresAt),
    error: toError(d.error),
  };
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** list()'s answer. */
export function parseDownloads(json: string): WolvyDownload[] {
  const a = parseJson(json);
  return Array.isArray(a)
    ? a
        .filter((d) => d != null && typeof d === 'object')
        .map((d) => toDownload(d as Record<string, unknown>))
    : [];
}

/** 0xAARRGGBB as a positive number, whatever sign the native side gave it. Null when not a number. */
export function argbColor(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  const u32 = 2 ** 32;
  return ((value % u32) + u32) % u32;
}

/** getVideoInfo()'s answer: null before the video is loaded. */
export function parseVideoInfo(json: string): WolvyVideoInfo | null {
  const d = parseJson(json);
  if (d == null || typeof d !== 'object' || Array.isArray(d)) return null;
  const info = d as WolvyVideoInfo;
  return { ...info, playerColor: argbColor(info.playerColor) };
}

/** get()'s answer: null when there is no such download. */
export function parseDownload(json: string): WolvyDownload | null {
  const d = parseJson(json);
  return d != null && typeof d === 'object' && !Array.isArray(d)
    ? toDownload(d as Record<string, unknown>)
    : null;
}

/** Reads one native download event (its name and its data as JSON). Null for an unknown name or bad JSON. */
export function parseDownloadEvent(
  name: string,
  json: string
): WolvyDownloadEvent | null {
  const d = parseJson(json);
  if (d == null || typeof d !== 'object') return null;
  const data = d as Record<string, unknown>;
  const download = () =>
    toDownload((data.download ?? {}) as Record<string, unknown>);
  switch (name) {
    case 'downloadProgress':
    case 'downloadState':
      return { name, download: download() };
    case 'downloadFailed': {
      const dl = download();
      return {
        name,
        download: dl,
        error: toError(data.error) ?? dl.error ?? new WolvyError('failed', ''),
      };
    }
    case 'downloadRemoved':
      return { name, videoId: str(data.videoId) ?? '' };
  }
  return null;
}
