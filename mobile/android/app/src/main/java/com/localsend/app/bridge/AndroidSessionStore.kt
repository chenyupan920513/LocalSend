package com.localsend.app.bridge

import android.content.Context
import uniffi.core_adapter.SessionStore

/**
 * Implements the UniFFI `SessionStore` callback interface backed by
 * `SharedPreferences`.
 *
 * Layout:
 *   `session:<id>`        → session JSON
 *   `checkpoint:<id>`     → checkpoint JSON
 *   `sessions`            → comma-separated list of session ids (for `listSessions`)
 */
class AndroidSessionStore(
    context: Context,
) : SessionStore {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun saveSession(sessionId: String, sessionData: String) {
        prefs.edit().putString(keySession(sessionId), sessionData).apply()
        addToIndex(sessionId)
    }

    override fun loadSession(sessionId: String): String? =
        prefs.getString(keySession(sessionId), null)

    override fun listSessions(): List<String> {
        val raw = prefs.getString(KEY_INDEX, "") ?: ""
        if (raw.isEmpty()) return emptyList()
        return raw.split(SEPARATOR).filter { it.isNotEmpty() }
    }

    override fun deleteSession(sessionId: String) {
        prefs.edit()
            .remove(keySession(sessionId))
            .remove(keyCheckpoint(sessionId))
            .apply()
        removeFromIndex(sessionId)
    }

    override fun saveCheckpoint(sessionId: String, checkpointJson: String) {
        prefs.edit().putString(keyCheckpoint(sessionId), checkpointJson).apply()
    }

    override fun loadCheckpoint(sessionId: String): String? =
        prefs.getString(keyCheckpoint(sessionId), null)

    private fun addToIndex(sessionId: String) {
        val current = listSessions().toMutableSet()
        if (current.add(sessionId)) {
            prefs.edit().putString(KEY_INDEX, current.joinToString(SEPARATOR)).apply()
        }
    }

    private fun removeFromIndex(sessionId: String) {
        val current = listSessions().toMutableSet()
        if (current.remove(sessionId)) {
            prefs.edit().putString(KEY_INDEX, current.joinToString(SEPARATOR)).apply()
        }
    }

    companion object {
        private const val PREFS_NAME = "localsend_sessions"
        private const val KEY_INDEX = "sessions"
        private const val SEPARATOR = ","

        private fun keySession(id: String) = "session:$id"
        private fun keyCheckpoint(id: String) = "checkpoint:$id"
    }
}
