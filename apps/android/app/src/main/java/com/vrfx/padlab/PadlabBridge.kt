package com.vrfx.padlab

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * window.PadlabAndroid — the web app's way to reach Android (apps/web/src/platform.ts has the other half).
 * Methods marked @JavascriptInterface run on WebView's bridge thread, not the UI thread.
 */
class PadlabBridge(private val activity: MainActivity, private val web: WebView) {

    companion object {
        const val REQ_SAVE = 7302
        private const val TAG = "PADLAB"
    }

    private class Save(val id: String, val name: String, val mime: String, val file: File)

    private val open = ConcurrentHashMap<String, Save>()
    private val counter = AtomicInteger()
    private val saveDir = File(activity.cacheDir, "saves").apply {
        deleteRecursively()
        mkdirs()
    }

    // UI thread only: Android shows one Save picker at a time, so BOUNCE's WAV + MP3 wait their turn.
    private val queue = ArrayDeque<Save>()
    private var active: Save? = null

    @JavascriptInterface
    fun version(): String {
        val info = activity.packageManager.getPackageInfo(activity.packageName, 0)
        return "${info.versionName} (${info.longVersionCode})"
    }

    @JavascriptInterface
    fun saveBegin(name: String, mime: String): String {
        val id = "save${counter.incrementAndGet()}"
        val file = File(saveDir, id).apply { delete() }
        open[id] = Save(id, cleanName(name), mime.ifBlank { "application/octet-stream" }, file)
        return id
    }

    @JavascriptInterface
    fun saveChunk(id: String, base64: String) {
        val save = open[id] ?: return
        FileOutputStream(save.file, true).use { it.write(Base64.decode(base64, Base64.DEFAULT)) }
    }

    @JavascriptInterface
    fun saveEnd(id: String) {
        val save = open.remove(id) ?: return
        if (!save.file.exists()) save.file.createNewFile()
        activity.runOnUiThread {
            queue.addLast(save)
            nextSave()
        }
    }

    @JavascriptInterface
    fun print(title: String, html: String) {
        activity.runOnUiThread { activity.printHtml(title, html) }
    }

    private fun nextSave() {
        if (active != null) return
        val save = queue.removeFirstOrNull() ?: return
        active = save
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = save.mime
            putExtra(Intent.EXTRA_TITLE, save.name)
        }
        try {
            activity.startActivityForResult(intent, REQ_SAVE)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(activity, R.string.no_app, Toast.LENGTH_LONG).show()
            finish(save, null)
        }
    }

    /** Called by MainActivity with the Save picker's answer. */
    fun onSaveResult(resultCode: Int, data: Intent?) {
        val save = active ?: return
        val uri = if (resultCode == Activity.RESULT_OK) data?.data else null
        if (uri == null) {
            finish(save, null)
            return
        }
        Thread {
            val name = try {
                activity.contentResolver.openOutputStream(uri, "wt")!!.use { out ->
                    save.file.inputStream().use { it.copyTo(out, 1 shl 16) }
                }
                displayName(uri) ?: save.name
            } catch (e: Exception) {
                Log.w(TAG, "Save failed", e)
                null
            }
            activity.runOnUiThread {
                Toast.makeText(
                    activity,
                    activity.getString(if (name != null) R.string.saved else R.string.save_failed, name ?: save.name),
                    Toast.LENGTH_SHORT,
                ).show()
                finish(save, name)
            }
        }.start()
    }

    private fun finish(save: Save, savedAs: String?) {
        save.file.delete()
        val detail = JSONObject().put("id", save.id).put("ok", savedAs != null)
        if (savedAs != null) detail.put("name", savedAs)
        web.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('padlab-saved',{detail:$detail}))", null,
        )
        active = null
        nextSave()
    }

    private fun displayName(uri: Uri): String? = try {
        activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
    } catch (_: Exception) {
        null
    }

    private fun cleanName(name: String) =
        name.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), " ").trim().ifEmpty { "PADLAB file" }
}
