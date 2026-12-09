package net.wolvy.player.reactnative

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager

class WolvyPlayerPackage : BaseReactPackage() {
    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        listOf(WolvyPlayerViewManager())

    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = when (name) {
        WolvyPlayerModule.NAME -> WolvyPlayerModule(reactContext)
        WolvyDownloadsModule.NAME -> WolvyDownloadsModule(reactContext)
        else -> null
    }

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(
            WolvyPlayerModule.NAME to ReactModuleInfo(
                WolvyPlayerModule.NAME, WolvyPlayerModule.NAME,
                false, // canOverrideExistingModule
                false, // needsEagerInit
                false, // isCxxModule
                true,  // isTurboModule
            ),
            WolvyDownloadsModule.NAME to ReactModuleInfo(
                WolvyDownloadsModule.NAME, WolvyDownloadsModule.NAME,
                false, // canOverrideExistingModule
                true,  // needsEagerInit: made at start, to open the downloads of an app that has any
                false, // isCxxModule
                true,  // isTurboModule
            ),
        )
    }
}
