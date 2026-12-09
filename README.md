# Wolvy React Native SDK (`@wolvy/react-native`)

**1.0.0.** Android and iOS, with offline downloads. React Native 0.85 and the new architecture (a Fabric component and a TurboModule).

Plays Wolvy's DRM-protected video in React Native apps with the viewer watermark, screen-capture protection and the account's quality rules, and the same methods and events as Wolvy's web Player API. Built on the [Wolvy Android SDK](https://github.com/Wolvy-Media-Hub/Wolvy-SDK-Android) (Widevine) and the [Wolvy iOS SDK](https://github.com/Wolvy-Media-Hub/Wolvy-SDK-iOS) (FairPlay): this package holds no playback logic of its own, and the same JavaScript runs on both.

- Your app's package name (Android) and bundle id (iOS) must be on your account's **Allowed apps** (Wolvy dashboard → Settings → Apps), each with its platform.
- The viewer token is signed on **your server** (`POST /v1/videos/{id}/playback-tokens`, or the [PHP](https://github.com/Wolvy-Media-Hub/Wolvy-SDK-PHP) and [Node.js](https://github.com/Wolvy-Media-Hub/Wolvy-SDK-Node) SDKs). Keep it short-lived and give a `tokenProvider`.

## Install

```bash
npm install @wolvy/react-native
```

React Native 0.85 or later with the new architecture.

- **Android:** the Wolvy Android SDK (`net.wolvy:wolvy-player`) comes from Maven Central with it. `minSdkVersion` 24.
- **iOS:** `cd ios && pod install`. iOS 15.1 or later. The Wolvy iOS SDK is inside the package (a pinned copy of its sources, see `ios/CORE_VERSION`): CocoaPods trunk takes no new pods. Apps built with the iOS 27 SDK must use the UIScene life cycle (the example's `AppDelegate.swift` shows the change to React Native's template).

## Use

```tsx
import { useRef } from 'react';
import { WolvyPlayer, type WolvyPlayerHandle } from '@wolvy/react-native';

export function Lesson({ videoId, accountId, token }: Props) {
  const player = useRef<WolvyPlayerHandle>(null);
  return (
    <WolvyPlayer
      ref={player}
      style={{ width: '100%', aspectRatio: 16 / 9 }}
      video={{
        videoId,
        accountId,
        viewerToken: token,
        tokenProvider: (v) => myServer.freshViewerToken(v.videoId), // signed on your server
      }}
      onProgress={(p) => { if (p.percent >= 90) markLessonComplete(); }}  // seconds actually watched
      onError={(e) => log(e.code, e.reason)}
    />
  );
}
```

`videoFromEmbedUrl(url)` reads the three values from the `embed_url` that the playback-tokens call returns.

| Ref (`WolvyPlayerHandle`) | |
|---|---|
| `load(video, autoplay?, preferDownload?)` | Or the `video` prop. Plays the downloaded copy when there is one (see below); `preferDownload` false streams |
| `play()`, `pause()`, `seek(seconds)`, `mute()`, `unmute()`, `setVolume(0..1)` | |
| `setPlaybackRate(rate)` | 0.5, 0.75, 1, 1.25, 1.5 or 2 |
| `setQuality(height or null)`, `setCaptions(language or null)` | null = automatic / off |
| `getState()`, `getQualities()`, `getCaptions()`, `getProgress()`, `getVideoInfo()` | |
| `retry()` | After an error |

Methods called right after `<WolvyPlayer>` mounts (from your screen's own effect) and the `video` prop wait until the native view exists, then run in order.

| Props | |
|---|---|
| `video`, `autoplay` (default true), `preferDownload` (default true), `showControls` (default true) | |
| `onReady`, `onPlay`, `onPause`, `onEnded`, `onSeeked`, `onTimeUpdate`, `onProgress`, `onVolumeChange`, `onRateChange`, `onQualityChange`, `onCaptionsChange`, `onFullscreenChange`, `onError`, `onCaptionCue`, `onScreenCaptureChange` (iOS), `onEvent` (every event, typed) | |

Errors are `WolvyError` with the web codes (`network_error`, `playback_error`, `device_not_supported`, `not_ready`, `invalid_argument`, `destroyed`, `failed`) and a `reason` (`app_not_allowed`, `viewer_token_required`, `hardware_drm_required`…).

## Offline downloads

A viewer downloads a video in your app and watches it without a connection until its licence ends. The video stays encrypted in the app's private storage and plays only on that phone. Wolvy decides who may download, never the app:

- **Your account** turns offline on in the dashboard (every Multi-DRM plan) and sets how many days a download plays (7 by default, up to 30), how many devices a viewer may hold downloads on (2 by default) and whether Android phones with software DRM may download (off by default; then 480p at most).
- **Your server** allows it per viewer: `allow_download: true` (or a number of days) on `POST /v1/videos/{id}/playback-tokens`.
- **Only proven apps** download: set up app protection first (below). A sideloaded, re-signed or modified app is refused (`attestation_required`).

**Android:** declare the Wolvy Android SDK's download service in `android/app/src/main/AndroidManifest.xml` (apps that only stream need nothing):

```xml
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<application …>
    <service
        android:name="net.wolvy.player.WolvyDownloadService"
        android:exported="false"
        android:foregroundServiceType="dataSync" />
</application>
```

On Android 13 and later, ask for the notification permission before the first download so its progress notification shows (`PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)`; the example does). Downloads run without it, with no notification.

**iOS:** downloads go on in the background. So that downloads which finish while the app is not running complete, pass iOS's call on in `AppDelegate.swift` (the example does). FairPlay downloads need a real iPhone or iPad.

```swift
import WolvyReactNative

func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
                 completionHandler: @escaping () -> Void) {
  if WolvyRNDownloads.handleEventsForBackgroundURLSession(identifier, completionHandler: completionHandler) { return }
  completionHandler()
}
```

```ts
import { WolvyDownloads } from '@wolvy/react-native';

// Renewals need a fresh token that allows downloads when the one kept with the download has expired.
WolvyDownloads.tokenProvider = (video) => myServer.viewerToken(video.videoId, { download: true });
const sub = WolvyDownloads.addListener((e) => {
  if (e.name === 'downloadProgress') showProgress(e.download.videoId, e.download.percent);
  else if (e.name === 'downloadFailed') showError(e.error.reason); // device_limit, download_not_allowed…
  else refreshList();
});
await WolvyDownloads.download({ videoId, accountId: 42, viewerToken: tokenWithAllowDownload }); // 720p by default

// Later, online or not: <WolvyPlayer video={…} /> plays the downloaded copy.
```

| `WolvyDownloads` | |
|---|---|
| `download(video, maxHeight = 720)` | The tallest quality at or under `maxHeight` (480 at most on an Android phone with software DRM), its audio and captions. The licence is asked for first, so a refused download uses no bandwidth. Calling it again continues a stopped download or renews a due licence |
| `pause(videoId)`, `resume(videoId)` | |
| `remove(videoId)`, `removeAll()` | Deletes the files and the licence, and tells Wolvy (now or when next online), which frees the viewer's device |
| `list()`, `get(videoId)` | `WolvyDownload`: `state` (`queued`, `downloading`, `paused`, `downloaded`, `expired`, `revoked`, `failed`), `percent`, `bytes`, `height`, `expiresAt` (Unix seconds), `error` |
| `sync()` | Sends offline plays, deletes revoked downloads and renews due licences. The SDK also does it when the app starts, when the network comes back and after each play |
| `tokenProvider` | For renewals, see above |
| `addListener(listener)` | `downloadProgress` (about once a second), `downloadState`, `downloadFailed` (with `error`), `downloadRemoved` (with `videoId`). Returns `{ remove() }` |

- **Licence time** counts from the download (or the last renewal), played or not. While the phone is online, the SDK renews it by itself with a token that allows downloads: the one kept with the download while it is valid, the one the video is played with, or `tokenProvider`'s. A phone that stays offline past the end gets `download_expired` until it is online again.
- **Revocation:** when you remove a viewer's downloads (dashboard, or `DELETE /v1/viewers/{viewer_id}/downloads`), the SDK finds it the next time the phone is online and deletes the files (`revoked`).
- **Analytics:** a download is not a view. Plays of a downloaded video are kept on the phone and sent when it is online.
- **Failure reasons** (`WolvyError.reason`): `offline_not_allowed`, `download_not_allowed`, `device_limit`, `attestation_required`, `download_not_supported`, `download_revoked`, `hardware_drm_required`, `licence_refused`, `storage_full`, `network`; `download_service_missing` when the Android service is not declared.

## Good to know

- **Keep `<WolvyPlayer>` mounted.** The native player lives in the component: if React unmounts it (for example, moving it into a `Modal` for fullscreen), playback starts again from the beginning. For fullscreen, change its style in place (the example shows how).
- **Screen capture.** Android: the whole window is protected from screenshots and recordings while the player is on screen (FLAG_SECURE). iOS: iOS keeps the FairPlay picture out of screenshots, recordings and mirroring by itself (the picture is black there); `onScreenCaptureChange` says when a recording or mirroring starts or stops, if you want to do more (pause, cover).
- **Quality.** Android follows Wolvy's licence server: hardware DRM gets every quality, software DRM 480p and below, and nothing at all when the account has App-Only on. iOS has hardware DRM on every device; `setQuality` sets a ceiling there (AVPlayer adapts below it). FairPlay needs a real iPhone or iPad: the simulator shows the steps up to the licence only.
- **Fullscreen**: the player's button calls `onFullscreenChange`; your app resizes the view (the example shows how).
- **App protection.** Set it up once per app in the dashboard (Settings → Apps → Allowed apps → Protection):
  - **Android:** the app signing key's SHA-256 and your own Play Integrity keys;
  - **iOS:** your Apple team id.

  The app then proves it is genuine before playback, and plays like Wolvy Player (with App-Only on, also on Android phones without hardware DRM). Only your published app is proven: sideloaded or re-signed copies, rooted phones and emulators are refused. There's nothing to code. `state.attested` says whether it applies.

## Develop

Run `yarn install`, `yarn lint`, `yarn typecheck`, `yarn test`, and `cd example/android && ./gradlew assembleRelease` (Android) or `cd example/ios && pod install` then build `ReactNativeExample.xcworkspace` in Xcode (iOS; CocoaPods wants a UTF-8 locale, `export LANG=en_US.UTF-8`). Add `net.wolvy.player.reactnative.example` to a test account's Allowed apps, platform Android and platform iOS. The example's **Download**, **Remove**, **List** and **Sync** buttons try offline downloads (the account needs offline on, the token `allow_download`, and the app's protection set up).

On iOS the native side is thin glue: `ios/WolvyPlayerComponentView.mm` (the Fabric view; codegen name `WolvyPlayerView`), `ios/WolvyPlayerModule.mm` (the TurboModule) and `ios/WolvyRNPlayer.swift` (the player); `ios/WolvyDownloadsModule.mm` and `ios/WolvyRNDownloads.swift` for downloads. To update the Wolvy iOS SDK inside the package: `scripts/sync-ios-core.sh ../Wolvy-SDK-iOS` (a checkout at the wanted tag); CI checks the copy against the commit in `ios/CORE_VERSION`. `spike/` is an early test app.

To try changes to the Wolvy Android SDK, build it into your local Maven repository and set `wolvy.useMavenLocal=true` in the app's `android/gradle.properties`:

```bash
git clone https://github.com/Wolvy-Media-Hub/Wolvy-SDK-Android && cd Wolvy-SDK-Android && ./gradlew :wolvy-player:publishToMavenLocal
```

## Licence

Apache License 2.0 ([LICENSE](LICENSE)).
