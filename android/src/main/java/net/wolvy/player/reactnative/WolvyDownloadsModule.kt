package net.wolvy.player.reactnative

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.annotations.ReactModule
import net.wolvy.player.ViewerTokenProvider
import net.wolvy.player.WolvyDownload
import net.wolvy.player.WolvyDownloadListener
import net.wolvy.player.WolvyDownloads
import net.wolvy.player.WolvyError
import net.wolvy.player.WolvyVideo
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * JavaScript's WolvyDownloads: the Wolvy Android SDK's WolvyDownloads. No download logic here:
 * commands go to the core on the main thread, events and token requests go to JavaScript.
 *
 * React Native makes this module when it starts (needsEagerInit), and the core is opened then if
 * this app has downloaded before, so unfinished downloads go on and offline plays, revocations and
 * renewals are handled from the app's start. Otherwise it is opened on the first call: apps that
 * only stream never open the download cache.
 */
@ReactModule(name = WolvyDownloadsModule.NAME)
class WolvyDownloadsModule(context: ReactApplicationContext) : NativeWolvyDownloadsModuleSpec(context), WolvyDownloadListener {

    private var downloads: WolvyDownloads? = null
    @Volatile private var invalidated = false
    private val nextRequest = AtomicInteger(1)
    private val pending = ConcurrentHashMap<Int, Pair<CountDownLatch, Array<String?>>>()

    init {
        WolvyDownloads.setSdkHeader(WolvyRNView.SDK)
        // After this constructor, on the main thread. Nothing here may stop the app from starting.
        if (usedBefore(context)) {
            Handler(Looper.getMainLooper()).post {
                if (invalidated) return@post
                try {
                    downloads()
                } catch (e: Exception) {
                    Log.w(TAG, "downloads not opened at start: ${e.javaClass.simpleName}")
                }
            }
        }
    }

    override fun getName(): String = NAME

    /** Main thread only. */
    private fun downloads(): WolvyDownloads =
        downloads ?: WolvyDownloads.get(reactApplicationContext).also { it.addListener(this); downloads = it }

    private fun run(promise: Promise, action: (WolvyDownloads) -> Any?) {
        UiThreadUtil.runOnUiThread {
            try {
                promise.resolve(action(downloads()))
            } catch (e: WolvyError) {
                promise.reject(e.code.value, e.message, Arguments.createMap().apply { putString("reason", e.reason) })
            } catch (e: IllegalArgumentException) {
                promise.reject(WolvyError.Code.INVALID_ARGUMENT.value, e.message)
            } catch (e: IllegalStateException) {
                if (isServiceMissing(e)) {
                    promise.reject(WolvyError.Code.FAILED.value, e.message,
                        Arguments.createMap().apply { putString("reason", "download_service_missing") })
                } else {
                    promise.reject(WolvyError.Code.FAILED.value, e.message ?: e.javaClass.simpleName)
                }
            } catch (e: Exception) {
                // Anything else still settles the promise instead of crashing the app.
                promise.reject(WolvyError.Code.FAILED.value, e.message ?: e.javaClass.simpleName)
            }
        }
    }

    /** hasTokenProvider: JavaScript has a download token provider (the global one or a video's). */
    override fun download(videoId: String, accountId: Double, viewerToken: String, hasTokenProvider: Boolean, maxHeight: Double, promise: Promise) =
        run(promise) { d ->
            // The video's own provider stays in JavaScript: the core gets none with the video.
            val video = WolvyVideo(videoId, accountId.toLong(), viewerToken, null)
            if (hasTokenProvider) installProvider(d) else uninstallProvider()
            d.download(video, maxHeight.toInt())
            null
        }

    override fun pause(videoId: String, promise: Promise) = run(promise) { d -> d.pause(videoId); null }
    override fun resume(videoId: String, promise: Promise) = run(promise) { d -> d.resume(videoId); null }
    override fun remove(videoId: String, promise: Promise) = run(promise) { d -> d.remove(videoId); null }
    override fun removeAll(promise: Promise) = run(promise) { d -> d.removeAll(); null }
    override fun list(promise: Promise) = run(promise) { d -> JSONArray(d.list().map { it.json() }).toString() }
    override fun get(videoId: String, promise: Promise) = run(promise) { d -> d.get(videoId)?.json()?.toString() ?: "null" }
    override fun sync(promise: Promise) = run(promise) { d -> d.sync(); null }

    override fun listen() = runQuietly("listen") { downloads() }

    /** enabled: JavaScript has a download token provider (the global one or a video's). */
    override fun setTokenProvider(enabled: Boolean) = runQuietly("setTokenProvider") {
        if (enabled) installProvider(downloads()) else uninstallProvider()
    }

    /** For the methods without a promise: on the main thread, and nothing thrown reaches its looper. */
    private fun runQuietly(name: String, action: () -> Unit) {
        UiThreadUtil.runOnUiThread {
            try {
                action()
            } catch (e: Exception) {
                Log.w(TAG, "$name: ${e.javaClass.simpleName}")
            }
        }
    }

    // Tokens: one provider for the core, which asks JavaScript with the video id. JavaScript picks
    // the video's own provider or WolvyDownloads.tokenProvider; the providers stay there.

    /** Main thread. JavaScript has a provider: the core's tokenProvider becomes this module's. */
    private fun installProvider(d: WolvyDownloads) {
        owners.removeAll { it.get().let { o -> o == null || o === this } }
        owners.add(WeakReference(this))
        d.tokenProvider = tokenProvider
    }

    /**
     * Main thread. JavaScript has none, or is gone: when the core's tokenProvider is still this
     * module's, it becomes the one of the React Native instance before that still has one, or none.
     * Another instance's provider is left alone.
     */
    private fun uninstallProvider() {
        owners.removeAll { it.get().let { o -> o == null || o === this } }
        val d = downloads ?: return
        if (d.tokenProvider === tokenProvider) d.tokenProvider = owners.lastOrNull()?.get()?.tokenProvider
    }

    /** Runs on the downloads' background thread; JavaScript answers with resolveViewerToken. */
    private val tokenProvider = ViewerTokenProvider { video ->
        if (invalidated) throw IOException("React Native is gone.")
        val id = nextRequest.getAndIncrement()
        val latch = CountDownLatch(1)
        val slot = arrayOfNulls<String>(2) // [token, error]
        pending[id] = latch to slot
        UiThreadUtil.runOnUiThread {
            emitOnTokenRequest(Arguments.createMap().apply {
                putInt("requestId", id)
                putString("videoId", video.videoId)
                putDouble("accountId", video.accountId.toDouble())
                // The token kept with the download stays here: JavaScript gets a placeholder.
            })
        }
        try {
            if (!latch.await(30, TimeUnit.SECONDS)) throw IOException("The app's token provider did not answer in 30 s.")
        } finally {
            pending.remove(id)
        }
        slot[1]?.takeIf { it.isNotEmpty() }?.let { throw IOException("The app's token provider failed: $it") }
        slot[0]?.takeIf { it.isNotEmpty() }
    }

    override fun resolveViewerToken(requestId: Double, token: String, error: String) {
        val (latch, slot) = pending[requestId.toInt()] ?: return
        slot[0] = token
        slot[1] = error
        latch.countDown()
    }

    // Events, on the main thread.

    override fun onDownloadProgress(download: WolvyDownload) = send("downloadProgress", JSONObject().put("download", download.json()))
    override fun onDownloadState(download: WolvyDownload) = send("downloadState", JSONObject().put("download", download.json()))
    override fun onDownloadFailed(download: WolvyDownload, error: WolvyError) =
        send("downloadFailed", JSONObject().put("download", download.json()).put("error", error.json()))
    override fun onDownloadRemoved(videoId: String) = send("downloadRemoved", JSONObject().put("videoId", videoId))

    private fun send(name: String, data: JSONObject) {
        // Before JavaScript first uses this module (downloads opened at start), nobody listens.
        if (invalidated || mEventEmitterCallback == null) return
        emitOnDownloadEvent(Arguments.createMap().apply {
            putString("name", name)
            putString("data", data.toString())
        })
    }

    override fun invalidate() {
        invalidated = true
        UiThreadUtil.runOnUiThread {
            try {
                downloads?.removeListener(this)
                // This module's provider fails from now on: the core stops asking it.
                uninstallProvider()
            } catch (e: Exception) {
                Log.w(TAG, "invalidate: ${e.javaClass.simpleName}")
            }
        }
        pending.values.forEach { (latch, slot) -> slot[1] = "React Native is gone."; latch.countDown() }
        super.invalidate()
    }

    companion object {
        /**
         * The modules whose JavaScript has a download token provider, oldest first (main thread).
         * The newest one's is the core's tokenProvider.
         */
        private val owners = ArrayList<WeakReference<WolvyDownloadsModule>>()

        const val NAME = "WolvyDownloadsModule"
        private const val TAG = "WolvyPlayer"

        /**
         * Whether this app has downloaded before: the same check as the Wolvy Android SDK's own
         * (its download store, kept in the app's no-backup files once anything was downloaded).
         */
        internal fun usedBefore(context: Context): Boolean =
            File(File(context.noBackupFilesDir, "wolvy-offline"), "downloads.json").exists()

        /** The core's IllegalStateException when WolvyDownloadService is not declared in the app's manifest. */
        internal fun isServiceMissing(e: IllegalStateException): Boolean =
            e.message?.contains("WolvyDownloadService") == true
    }
}

internal fun WolvyDownload.json(): JSONObject = JSONObject()
    .put("videoId", videoId).put("accountId", accountId).put("title", title ?: JSONObject.NULL)
    .put("state", state.value).put("percent", percent.toDouble()).put("bytes", bytes)
    .put("height", height ?: JSONObject.NULL).put("expiresAt", expiresAt ?: JSONObject.NULL)
    .put("error", error?.json() ?: JSONObject.NULL)

internal fun WolvyError.json(): JSONObject = JSONObject()
    .put("code", code.value).put("message", message ?: "").put("reason", reason ?: JSONObject.NULL)
