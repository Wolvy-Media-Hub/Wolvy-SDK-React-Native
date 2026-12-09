# Changelog

## 1.0.0

- **The first stable release.** From here the public API follows semantic versioning: nothing breaks before 2.0.0.
- **Offline downloads**, from the Wolvy Android SDK 1.0.0 and iOS SDK 1.0.0: `WolvyDownloads` (`download`, `pause`, `resume`, `remove`, `removeAll`, `list`, `get`, `sync`, `tokenProvider`, `addListener`). A viewer downloads a video and plays it offline until its licence ends; the account, your server (`allow_download` on the viewer token) and app protection decide who may. The downloads belong to the native side, so they go on with no screen open (and in the background on iOS).
- `<WolvyPlayer>` and `load()` play the downloaded copy when there is one; `preferDownload` false streams.
- An app that has downloaded before opens its downloads when it starts (Android: React Native makes the downloads module at start; iOS: when the app has finished launching), without waiting for JavaScript: unfinished downloads go on, and offline plays are sent and due licences renewed from the app's start. Apps that only stream still never open the download cache.
- The peer dependencies say what the package needs: React Native 0.85 or later and React 19.2 or later.
- `videoFromEmbedUrl` throws `WolvyError('invalid_argument')` for a URL with a broken %-escape too; it threw a `URIError`.
- `onScreenCaptureChange` (iOS): the screen started or stopped being recorded, mirrored or captured.
- `onCaptionCue` comes on iOS too; its doc said Android only.
- A `video` given when `<WolvyPlayer>` mounts, and `load()` or any other method called from a screen's own effect right after mount, wait for the native view and then run in order. They used to fail with `destroyed` ("The player view is not mounted.") when React Native had not made the view yet.
- Android: declare `WolvyDownloadService` in the app's manifest to download (README). iOS: pass `handleEventsForBackgroundURLSession` on to `WolvyRNDownloads` in the app delegate (README).
- A player's token request for a video that `load()` has since replaced gets an error, never the new video's token, and a token that arrives late no longer brings the earlier video back.
- `accountId` must be a safe integer (`Number.isSafeInteger`), also in `videoFromEmbedUrl`; a larger number is refused with `invalid_argument` (on iOS it used to stop the app).
- Download renewals no longer send the token kept with a download to JavaScript: the token provider gets the video id, the account id and `viewerToken: '-'`. `WolvyDownloads` keeps no viewer tokens in memory, and `remove()` and `removeAll()` forget the video's own token provider.
- Download token providers stay in JavaScript: the native side asks JavaScript with the video id, and JavaScript picks the video's own provider or `WolvyDownloads.tokenProvider`. When React Native reloads or an instance goes away, only its own provider is dropped on the native side (another instance's stays); the new one applies once a provider is set again.
- A fresh token from a player's `tokenProvider` goes to the native player only: JavaScript no longer keeps it, and the provider gets the video as it was loaded.
- Values of the wrong type (a missing or non-string `videoId` or `viewerToken`, a `tokenProvider` that is not a function, a `maxHeight` that is not a number) are refused with `invalid_argument` before they reach the native side, also in `pause`, `resume`, `remove` and `get`; on iOS they could stop the app. A token provider that gives something other than a string answers the native side with an error.
- Android: every player event reaches JavaScript; React Native could merge several of a frame into the last one (for example a `progress` just before `ended`).
- Android: an unexpected native error while opening the downloads, switching the download token provider or answering a token request no longer stops the app.
- iOS: a player is found only among its own React Native instance's views, so two instances in one app never reach each other's players or tokens.
- `getVideoInfo()`'s `playerColor` is a positive 0xAARRGGBB on Android too (it was negative there), as on iOS.
- iOS: the player is released as soon as React Native is done with its view.
- Android: an unexpected native error rejects the promise with `failed` instead of stopping the app, and `download_service_missing` is given only when `WolvyDownloadService` is not declared.
- iOS core copy: Wolvy-SDK-iOS 1.0.0 (`ios/CORE_VERSION`).

## 0.3.0

- **App protection**, from the Wolvy Android SDK 0.2.0 and iOS SDK 0.2.0. When the account sets up protection for the app (dashboard: Settings → Protection → Allowed apps → Protection), the app proves it is genuine before playback: on Android with the customer's own Google Play Integrity, on iOS with Apple's App Attest. A proven app signs its requests and plays like Wolvy Player. Without the setup, or when the proof fails, it plays as before, unless the account only allows proven apps. There's nothing to code.
- `WolvyState.attested` (in `onReady` and `getState()`). New error reasons: `attestation_required`, `device_compromised` (Android, `device_not_supported`), `app_not_genuine`, `attestation_failed`.
- iOS core copy: Wolvy-SDK-iOS 0.2.0 (`ios/CORE_VERSION`).

## 0.2.0

- **iOS**: the same JavaScript API on the Wolvy iOS SDK 0.1.0 (AVPlayer and FairPlay): a Fabric view and a TurboModule in Objective-C++ over a Swift player. iOS 15.1 or later, CocoaPods.
- The Wolvy iOS SDK's sources are carried in the package (`ios/CORE_VERSION`), since CocoaPods trunk takes no new pods.
- `setQuality` on iOS sets a ceiling; captions, chapters, the watermark, fullscreen and the token provider work as on Android.
- The example app has an iOS app (UIScene life cycle, required by the iOS 27 SDK).

## 0.1.0

First release of `@wolvy/react-native`.

- `<WolvyPlayer>` (a Fabric component) on the Wolvy Android SDK 0.1.0: Wolvy's Widevine playback in your own app, with the viewer watermark and screen-capture protection.
- The web Player API's methods on a ref (`WolvyPlayerHandle`), its events as props (`onReady`, `onProgress`, `onError`…) and its error codes.
- Short viewer tokens: `video.tokenProvider` is asked for a fresh token from your server before one expires and once if Wolvy refuses it.
- Android only, React Native 0.85 or later with the new architecture. Keep `<WolvyPlayer>` mounted: the player lives in the component.
- Apache License 2.0.
