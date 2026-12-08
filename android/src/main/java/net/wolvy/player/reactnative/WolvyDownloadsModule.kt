package net.wolvy.player.reactnative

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
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * JavaScript's WolvyDownloads: the Wolvy Android SDK's WolvyDownloads. No download logic here:
 * commands go to the core on the main thread, events and token requests go to JavaScript. The
 * core is opened on the first call, so apps that only stream never open the download cache.
 */
@ReactModule(name = WolvyDownloadsModule.NAME)
class WolvyDownloadsModule(context: ReactApplicationContext) : NativeWolvyDownloadsModuleSpec(context), WolvyDownloadListener {

    private var downloads: WolvyDownloads? = null
    @Volatile private var invalidated = false
    private val nextRequest = AtomicInteger(1)
    private val pending = ConcurrentHashMap<Int, Pair<CountDownLatch, Array<String?>>>()

    init {
        WolvyDownloads.setSdkHeader(WolvyRNView.SDK)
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
                // WolvyDownloadService is not declared in the app's AndroidManifest.xml.
                promise.reject(WolvyError.Code.FAILED.value, e.message,
                    Arguments.createMap().apply { putString("reason", "download_service_missing") })
            }
        }
    }

    override fun download(videoId: String, accountId: Double, viewerToken: String, hasTokenProvider: Boolean, maxHeight: Double, promise: Promise) =
        run(promise) { d ->
            d.download(WolvyVideo(videoId, accountId.toLong(), viewerToken, if (hasTokenProvider) tokenProvider else null), maxHeight.toInt())
            null
        }

    override fun pause(videoId: String, promise: Promise) = run(promise) { d -> d.pause(videoId); null }
    override fun resume(videoId: String, promise: Promise) = run(promise) { d -> d.resume(videoId); null }
    override fun remove(videoId: String, promise: Promise) = run(promise) { d -> d.remove(videoId); null }
    override fun removeAll(promise: Promise) = run(promise) { d -> d.removeAll(); null }
    override fun list(promise: Promise) = run(promise) { d -> JSONArray(d.list().map { it.json() }).toString() }
    override fun get(videoId: String, promise: Promise) = run(promise) { d -> d.get(videoId)?.json()?.toString() ?: "null" }
    override fun sync(promise: Promise) = run(promise) { d -> d.sync(); null }

    override fun listen() {
        UiThreadUtil.runOnUiThread { downloads() }
    }

    override fun setTokenProvider(enabled: Boolean) {
        UiThreadUtil.runOnUiThread { downloads().tokenProvider = if (enabled) tokenProvider else null }
    }

    // Tokens for renewals: asks JavaScript.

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
                putString("viewerToken", video.viewerToken)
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
        if (invalidated) return
        emitOnDownloadEvent(Arguments.createMap().apply {
            putString("name", name)
            putString("data", data.toString())
        })
    }

    override fun invalidate() {
        invalidated = true
        UiThreadUtil.runOnUiThread { downloads?.removeListener(this) }
        pending.values.forEach { (latch, slot) -> slot[1] = "React Native is gone."; latch.countDown() }
        super.invalidate()
    }

    companion object {
        const val NAME = "WolvyDownloadsModule"
    }
}

internal fun WolvyDownload.json(): JSONObject = JSONObject()
    .put("videoId", videoId).put("accountId", accountId).put("title", title ?: JSONObject.NULL)
    .put("state", state.value).put("percent", percent.toDouble()).put("bytes", bytes)
    .put("height", height ?: JSONObject.NULL).put("expiresAt", expiresAt ?: JSONObject.NULL)
    .put("error", error?.json() ?: JSONObject.NULL)

internal fun WolvyError.json(): JSONObject = JSONObject()
    .put("code", code.value).put("message", message ?: "").put("reason", reason ?: JSONObject.NULL)
