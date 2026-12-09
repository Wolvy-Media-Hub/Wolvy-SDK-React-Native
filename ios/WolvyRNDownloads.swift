import Foundation
import UIKit

/// JavaScript's WolvyDownloads: the Wolvy iOS SDK's `WolvyDownloads.shared` (in WolvyCore), with
/// the same names and data as on Android. No download logic here: the TurboModule
/// (WolvyDownloadsModule.mm) passes commands on, and events and token requests go back to
/// JavaScript. The core is opened when the app starts if it has downloaded before (`openIfUsed`),
/// else on the first call, so apps that only stream never start its background session.
@objc(WolvyRNDownloads)
@MainActor
public final class WolvyRNDownloads: NSObject, WolvyDownloadListener {
    /// X-Wolvy-SDK, e.g. `wolvy-react-native/1.0.0+ios.1.0.0`.
    static var sdk: String { "wolvy-react-native/\(WolvyRNPlayer.version)+ios.\(WolvyPlayer.sdkVersion)" }
    private static var headerSet = false

    /// The core's downloads, with this package's X-Wolvy-SDK.
    static func core() -> WolvyDownloads {
        let d = WolvyDownloads.shared
        if !headerSet {
            headerSet = true
            d.setSdkHeader(sdk)
        }
        return d
    }

    /// When this app has downloaded before, opens the downloads with this package's header: when
    /// the app starts (WolvyDownloadsModule.mm), so unfinished downloads go on and offline plays,
    /// revocations and renewals are handled from the start, without waiting for JavaScript.
    @objc public static func openIfUsed() {
        if WolvyDownloads.used { _ = core() }
    }

    /// Before a player loads: when this app has downloaded before, the player opens the downloads,
    /// so they get this package's header first.
    static func beforePlayback() {
        openIfUsed()
    }

    /// For the app delegate's `application(_:handleEventsForBackgroundURLSession:completionHandler:)`:
    /// lets downloads that finish while the app is not running complete. Returns false when the
    /// session is not the SDK's (call the handler yourself then).
    @objc public static func handleEventsForBackgroundURLSession(_ identifier: String,
                                                                 completionHandler: @escaping () -> Void) -> Bool {
        guard identifier == WolvyDownloads.sessionIdentifier else { return false }
        return core().handleEventsForBackgroundURLSession(identifier, completionHandler: completionHandler)
    }

    /// Every download event: its name and its data as JSON.
    @objc public var onEvent: ((String, String) -> Void)?
    /// A renewal needs a fresh token: the request id, the video id and the account id. The token
    /// kept with the download stays here.
    @objc public var onTokenRequest: ((Int, String, Double) -> Void)?

    /// The objects whose JavaScript has a download token provider, oldest first. The newest one's
    /// provider is the core's `tokenProvider`.
    private static var owners: [WeakOwner] = []

    private final class WeakOwner {
        weak var value: WolvyRNDownloads?
        init(_ value: WolvyRNDownloads) { self.value = value }
    }

    private var opened = false
    private var released = false
    private var nextRequest = 1
    private var pending: [Int: CheckedContinuation<String?, Error>] = [:]

    /// The core's downloads, with this object listening.
    private func downloads() -> WolvyDownloads {
        let d = Self.core()
        if !opened {
            opened = true
            d.addListener(self)
        }
        return d
    }

    /// React Native is going away: stop listening, take this object's token provider out of the
    /// core (another instance's stays), and fail any token request still waiting.
    @objc public func releaseDownloads() {
        guard !released else { return }
        released = true
        if opened { WolvyDownloads.shared.removeListener(self) }
        uninstallProvider()
        for continuation in pending.values {
            continuation.resume(throwing: TokenError(errorDescription: "React Native is gone."))
        }
        pending.removeAll()
    }

    // MARK: - Commands (from the TurboModule)

    /// Runs one command. `resolve` gets nil or a JSON string; `reject` gets the web error code,
    /// the message and the reason.
    @objc public func run(_ command: String, args: [String: Any],
                          resolve: @escaping (Any?) -> Void,
                          reject: @escaping (String, String, String?) -> Void) {
        let id = args["videoId"] as? String ?? ""
        do {
            switch command {
            case "listen": _ = downloads(); resolve(nil)
            case "download":
                // The video's own provider stays in JavaScript: the core gets none with the video.
                let video = try WolvyVideo(
                    videoId: id,
                    accountId: try WolvyRNPlayer.accountId(args["accountId"]),
                    viewerToken: args["viewerToken"] as? String ?? "")
                // hasTokenProvider: JavaScript has a provider (the global one or a video's).
                if args["hasTokenProvider"] as? Bool ?? false { installProvider() } else { uninstallProvider() }
                try downloads().download(video, maxHeight: (args["maxHeight"] as? NSNumber)?.intValue ?? WolvyDownloads.defaultMaxHeight)
                resolve(nil)
            case "pause": downloads().pause(id); resolve(nil)
            case "resume": downloads().resume(id); resolve(nil)
            case "remove": downloads().remove(id); resolve(nil)
            case "removeAll": downloads().removeAll(); resolve(nil)
            case "list": resolve(WolvyRNPlayer.json(downloads().list().map(Self.map)))
            case "get": resolve(downloads().get(id).map { WolvyRNPlayer.json(Self.map($0)) } ?? "null")
            case "sync": downloads().sync(); resolve(nil)
            case "setTokenProvider":
                if args["enabled"] as? Bool ?? false { installProvider() } else { uninstallProvider() }
                resolve(nil)
            default:
                reject(WolvyError.Code.failed.rawValue, "Unknown command \(command).", nil)
            }
        } catch let error as WolvyError {
            reject(error.code.rawValue, error.message, error.reason)
        } catch {
            reject(WolvyError.Code.failed.rawValue, error.localizedDescription, nil)
        }
    }

    /// The module's answer to a token request: a token, or an error message.
    @objc public func resolveToken(_ requestId: Int, token: String, error: String) {
        guard let continuation = pending.removeValue(forKey: requestId) else { return }
        if !error.isEmpty {
            continuation.resume(throwing: TokenError(errorDescription: "The app's token provider failed: \(error)"))
        } else {
            continuation.resume(returning: token.isEmpty ? nil : token)
        }
    }

    // MARK: - Tokens: one provider for the core, which asks JavaScript with the video id

    /// JavaScript has a provider: the core's `tokenProvider` becomes this object's. JavaScript picks
    /// the video's own provider or `WolvyDownloads.tokenProvider`; the providers stay there.
    private func installProvider() {
        Self.owners.removeAll { $0.value == nil || $0.value === self }
        Self.owners.append(WeakOwner(self))
        downloads().tokenProvider = tokenProvider()
    }

    /// JavaScript has none, or is gone: when the core's `tokenProvider` is this object's, it becomes
    /// the one of the React Native instance before that still has one, or none. Another instance's
    /// provider is left alone.
    private func uninstallProvider() {
        Self.owners.removeAll { $0.value == nil }
        let current = Self.owners.last?.value === self
        Self.owners.removeAll { $0.value === self }
        if current { Self.core().tokenProvider = Self.owners.last?.value?.tokenProvider() }
    }

    // MARK: - Asking JavaScript (30 s at most)

    private struct TokenError: LocalizedError {
        let errorDescription: String?
    }

    private func tokenProvider() -> WolvyViewerTokenProvider {
        { [weak self] video in
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String?, Error>) in
                Task { @MainActor in
                    guard let self, !self.released else {
                        continuation.resume(throwing: TokenError(errorDescription: "React Native is gone."))
                        return
                    }
                    let id = self.nextRequest
                    self.nextRequest += 1
                    self.pending[id] = continuation
                    DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
                        MainActor.assumeIsolated {
                            self?.pending.removeValue(forKey: id)?
                                .resume(throwing: TokenError(errorDescription: "The app's token provider did not answer in 30 s."))
                        }
                    }
                    self.onTokenRequest?(id, video.videoId, Double(video.accountId))
                }
            }
        }
    }

    // MARK: - Events

    public func onDownloadProgress(_ download: WolvyDownload) { send("downloadProgress", ["download": Self.map(download)]) }
    public func onDownloadState(_ download: WolvyDownload) { send("downloadState", ["download": Self.map(download)]) }
    public func onDownloadFailed(_ download: WolvyDownload, error: WolvyError) {
        send("downloadFailed", ["download": Self.map(download), "error": Self.map(error)])
    }
    public func onDownloadRemoved(_ videoId: String) { send("downloadRemoved", ["videoId": videoId]) }

    private func send(_ name: String, _ data: [String: Any]) {
        guard !released else { return }
        onEvent?(name, WolvyRNPlayer.json(data))
    }

    static func map(_ d: WolvyDownload) -> [String: Any] {
        let null = WolvyRNPlayer.null
        return [
            "videoId": d.videoId,
            "accountId": NSNumber(value: d.accountId),
            "title": null(d.title),
            "state": d.state.rawValue,
            "percent": d.percent,
            "bytes": NSNumber(value: d.bytes),
            "height": null(d.height),
            "expiresAt": null(d.expiresAt.map { NSNumber(value: $0) }),
            "error": null(d.error.map(map)),
        ]
    }

    static func map(_ e: WolvyError) -> [String: Any] {
        ["code": e.code.rawValue, "message": e.message, "reason": WolvyRNPlayer.null(e.reason)]
    }
}
