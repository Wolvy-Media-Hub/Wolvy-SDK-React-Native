import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ElementRef,
} from 'react';
import {
  findNodeHandle,
  Platform,
  StyleSheet,
  Text,
  View,
  type ViewProps,
} from 'react-native';
import NativeModule from './NativeWolvyPlayerModule';
import NativeView from './WolvyPlayerViewNativeComponent';
import {
  answerTokenRequest,
  checkVideo,
  parseEvent,
  parseVideoInfo,
  toState,
  toWolvyError,
  VIEW_MOUNTED_EVENT,
  ViewGate,
  WolvyError,
  type WolvyCaptions,
  type WolvyEvent,
  type WolvyProgress,
  type WolvyQualities,
  type WolvyState,
  type WolvyVideo,
  type WolvyVideoInfo,
} from './core';

/**
 * What a ref to <WolvyPlayer> offers: the web Player API's methods. Promises reject with
 * WolvyError. Methods called right after mount (from a screen's own effect) wait until the native
 * view exists, then run in the order called.
 */
export interface WolvyPlayerHandle {
  /**
   * Plays the downloaded copy when the video is downloaded (WolvyDownloads), with or without a
   * connection; preferDownload false streams it instead.
   */
  load(
    video: WolvyVideo,
    autoplay?: boolean,
    preferDownload?: boolean
  ): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  /** Returns the time jumped to. */
  seek(seconds: number): Promise<number>;
  mute(): Promise<void>;
  unmute(): Promise<void>;
  setVolume(volume: number): Promise<void>;
  setPlaybackRate(rate: number): Promise<void>;
  /** A height from getQualities(), or null for automatic. */
  setQuality(height: number | null): Promise<void>;
  /** A language from getCaptions(), or null to turn captions off. */
  setCaptions(language: string | null): Promise<void>;
  /** After an error: try again from where playback stopped. */
  retry(): Promise<void>;
  getState(): Promise<WolvyState>;
  getQualities(): Promise<WolvyQualities>;
  getCaptions(): Promise<WolvyCaptions>;
  getProgress(): Promise<WolvyProgress>;
  getVideoInfo(): Promise<WolvyVideoInfo | null>;
}

export interface WolvyPlayerProps extends ViewProps {
  /** Loaded when it changes (another video id or token). Or call ref.load(). */
  video?: WolvyVideo;
  /** Default true. */
  autoplay?: boolean;
  /** Default true: a downloaded video plays from the phone. False streams it. */
  preferDownload?: boolean;
  /** False for a bare player: draw your own controls with the ref's methods. */
  showControls?: boolean;
  onReady?: (state: WolvyState) => void;
  onPlay?: (currentTime: number) => void;
  onPause?: (currentTime: number) => void;
  onEnded?: () => void;
  onSeeked?: (currentTime: number) => void;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onProgress?: (progress: WolvyProgress) => void;
  onVolumeChange?: (volume: number, muted: boolean) => void;
  onRateChange?: (playbackRate: number) => void;
  onQualityChange?: (qualities: WolvyQualities) => void;
  onCaptionsChange?: (active: string | null) => void;
  /** The player's fullscreen button: your app resizes the view. */
  onFullscreenChange?: (fullscreen: boolean) => void;
  onError?: (error: WolvyError) => void;
  /** The caption text to show now, or null: for apps that draw their own captions. */
  onCaptionCue?: (text: string | null) => void;
  /**
   * iOS only: the screen started or stopped being recorded, mirrored or captured. iOS itself
   * blanks the protected video in captures; react if you want more (pause, cover). Android
   * protects the whole window instead and sends nothing.
   */
  onScreenCaptureChange?: (captured: boolean) => void;
  /** Every event, typed. */
  onEvent?: (event: WolvyEvent) => void;
}

/**
 * Wolvy's DRM-protected player (Widevine on Android, FairPlay on iOS, the viewer watermark,
 * screen-capture protection), on the native Wolvy Android and iOS SDKs. On Android, while it is
 * on screen the app's whole window is protected from capture.
 */
export const WolvyPlayer = forwardRef<WolvyPlayerHandle, WolvyPlayerProps>(
  function WolvyPlayerComponent(props, ref) {
    const {
      video,
      autoplay = true,
      preferDownload = true,
      showControls = true,
      style,
      ...viewProps
    } = props;
    const native = useRef<ElementRef<typeof NativeView>>(null);
    const propsRef = useRef(props);
    propsRef.current = props;
    const videoRef = useRef<WolvyVideo | undefined>(undefined);
    // Commands wait here until the native view exists (it says so with VIEW_MOUNTED_EVENT).
    const [gate] = useState(() => new ViewGate());

    const tag = useCallback((): number => {
      const t = native.current ? findNodeHandle(native.current) : null;
      if (t == null)
        throw new WolvyError(
          'not_ready',
          'The player view is not mounted yet.'
        );
      return t;
    }, []);

    const call = useCallback(
      async <T,>(fn: (viewTag: number) => Promise<T>): Promise<T> => {
        try {
          // not_ready at once when there is no native view to wait for (another platform).
          tag();
          // React Native makes the native view after this render's effects have run: a command
          // from the `video` prop or a screen's own effect waits for it.
          await gate.wait();
          return await fn(tag());
        } catch (e) {
          throw toWolvyError(e);
        }
      },
      [tag, gate]
    );

    const load = useCallback(
      async (v: WolvyVideo, play = true, local = true) => {
        checkVideo(v);
        videoRef.current = v;
        await call((t) =>
          NativeModule.load(
            t,
            v.videoId,
            v.accountId,
            v.viewerToken,
            v.tokenProvider != null,
            play,
            local
          )
        );
      },
      [call]
    );

    useImperativeHandle(
      ref,
      (): WolvyPlayerHandle => ({
        load,
        play: () => call((t) => NativeModule.play(t)),
        pause: () => call((t) => NativeModule.pause(t)),
        seek: (s) => call((t) => NativeModule.seek(t, s)),
        mute: () => call((t) => NativeModule.mute(t)),
        unmute: () => call((t) => NativeModule.unmute(t)),
        setVolume: (v) => call((t) => NativeModule.setVolume(t, v)),
        setPlaybackRate: (r) => call((t) => NativeModule.setPlaybackRate(t, r)),
        setQuality: (h) => call((t) => NativeModule.setQuality(t, h ?? -1)),
        setCaptions: (l) => call((t) => NativeModule.setCaptions(t, l ?? '')),
        retry: () => call((t) => NativeModule.retry(t)),
        getState: async () =>
          toState(JSON.parse(await call((t) => NativeModule.getState(t)))),
        getQualities: async () =>
          JSON.parse(
            await call((t) => NativeModule.getQualities(t))
          ) as WolvyQualities,
        getCaptions: async () =>
          JSON.parse(
            await call((t) => NativeModule.getCaptions(t))
          ) as WolvyCaptions,
        getProgress: async () =>
          JSON.parse(
            await call((t) => NativeModule.getProgress(t))
          ) as WolvyProgress,
        getVideoInfo: async () =>
          parseVideoInfo(await call((t) => NativeModule.getVideoInfo(t))),
      }),
      [call, load]
    );

    // Before the `video` effect: effects run in order.
    useEffect(() => {
      gate.attach();
      return () => gate.detach();
    }, [gate]);

    // The `video` prop: load when another video or token is given.
    const videoKey = video
      ? `${video.videoId}:${video.accountId}:${video.viewerToken}`
      : '';
    useEffect(() => {
      if (!video) return;
      let current = true;
      load(video, autoplay, preferDownload).catch((e: unknown) => {
        // A load that a newer video (or the component's removal) replaced reports nothing.
        if (current) propsRef.current.onError?.(toWolvyError(e));
      });
      return () => {
        current = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [videoKey]);

    const onWolvyEvent = useCallback(
      (e: { nativeEvent: { name: string; data: string } }) => {
        if (e.nativeEvent.name === VIEW_MOUNTED_EVENT) {
          gate.open();
          return;
        }
        const ev = parseEvent(e.nativeEvent.name, e.nativeEvent.data);
        if (!ev) return;
        const p = propsRef.current;
        p.onEvent?.(ev);
        switch (ev.name) {
          case 'ready':
            p.onReady?.(ev.state);
            break;
          case 'play':
            p.onPlay?.(ev.currentTime);
            break;
          case 'pause':
            p.onPause?.(ev.currentTime);
            break;
          case 'ended':
            p.onEnded?.();
            break;
          case 'seeked':
            p.onSeeked?.(ev.currentTime);
            break;
          case 'timeupdate':
            p.onTimeUpdate?.(ev.currentTime, ev.duration);
            break;
          case 'progress':
            p.onProgress?.(ev.progress);
            break;
          case 'volumechange':
            p.onVolumeChange?.(ev.volume, ev.muted);
            break;
          case 'ratechange':
            p.onRateChange?.(ev.playbackRate);
            break;
          case 'qualitychange':
            p.onQualityChange?.(ev.qualities);
            break;
          case 'captionschange':
            p.onCaptionsChange?.(ev.active);
            break;
          case 'fullscreenchange':
            p.onFullscreenChange?.(ev.fullscreen);
            break;
          case 'error':
            p.onError?.(ev.error);
            break;
          case 'captioncue':
            p.onCaptionCue?.(ev.text);
            break;
          case 'screencapturechange':
            p.onScreenCaptureChange?.(ev.captured);
            break;
        }
      },
      [gate]
    );

    const onTokenRequest = useCallback(
      async (e: { nativeEvent: { requestId: number; videoId: string } }) => {
        const { requestId, videoId } = e.nativeEvent;
        let viewTag: number;
        try {
          viewTag = tag();
        } catch {
          return;
        }
        // Answers only for the video asked about, even when load() switched videos meanwhile,
        // and only with a string (the native side trusts what JavaScript gives it).
        const { token, error } = await answerTokenRequest(videoId, videoRef);
        NativeModule.resolveViewerToken(viewTag, requestId, token, error);
      },
      [tag]
    );

    if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
      return (
        <View style={[styles.unsupported, style]} {...viewProps}>
          <Text style={styles.unsupportedText}>
            The Wolvy player runs on Android and iOS.
          </Text>
        </View>
      );
    }
    return (
      <NativeView
        ref={native}
        style={style}
        {...viewProps}
        showControls={showControls}
        onWolvyEvent={onWolvyEvent}
        onTokenRequest={onTokenRequest}
      />
    );
  }
);

const styles = StyleSheet.create({
  unsupported: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  unsupportedText: { color: '#fff' },
});

WolvyPlayer.displayName = 'WolvyPlayer';
