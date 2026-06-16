package com.localsend.app.bridge

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.DeviceEventManagerModule
import uniffi.core_adapter.EventCallback

/**
 * Implements the UniFFI `EventCallback` callback interface.
 *
 * Each `onEvent` call from Rust is forwarded to JS as a string payload on the
 * `LocalSendCoreEvent` channel. JS subscribes via
 * `DeviceEventEmitter.addListener('LocalSendCoreEvent', handler)`.
 */
class AndroidEventCallback(
    private val reactContext: ReactApplicationContext,
) : EventCallback {

    override fun onEvent(eventJson: String) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(EVENT_NAME, eventJson)
    }

    companion object {
        const val EVENT_NAME = "LocalSendCoreEvent"
    }
}
