package com.vrfx.padlab

import android.content.Context
import android.net.Uri
import android.util.Log
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream

/**
 * Serves PADLAB.Web from the APK's assets (www/, sound library in www/sounds/) at https://appassets.androidplatform.net/
 * — a real https origin, so Cache Storage, OPFS and AudioWorklet behave as they do in Chrome. Every response carries
 * the same isolation headers as Cloudflare Pages (apps/web/public/_headers).
 *
 * /__padlab/launch hands the web app a song opened from the Files app (see platform.ts), once.
 */
class AppAssetServer(private val context: Context) {

    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        const val START_URL = "$ORIGIN/"
        private const val TAG = "PADLAB"

        private val MIME = mapOf(
            "html" to "text/html",
            "js" to "text/javascript",
            "mjs" to "text/javascript",
            "css" to "text/css",
            "json" to "application/json",
            "webmanifest" to "application/manifest+json",
            "wasm" to "application/wasm",
            "png" to "image/png",
            "jpg" to "image/jpeg",
            "svg" to "image/svg+xml",
            "ico" to "image/x-icon",
            "woff2" to "font/woff2",
            "woff" to "font/woff",
            "ttf" to "font/ttf",
            "txt" to "text/plain",
            "md" to "text/markdown",
            "mp3" to "audio/mpeg",
            "wav" to "audio/wav",
            "ogg" to "audio/ogg",
            "opus" to "audio/ogg",
            "pack" to "application/octet-stream",
            "padlab" to "application/x-padlab",
        )
        private val TEXT = setOf("html", "js", "mjs", "css", "json", "webmanifest", "svg", "txt", "md")
    }

    /** A song Android asked PADLAB to open, waiting for the web app to collect it. */
    data class LaunchFile(val uri: Uri, val name: String)

    private val lock = Any()
    private var launch: LaunchFile? = null

    fun setLaunchFile(file: LaunchFile) = synchronized(lock) { launch = file }

    fun handle(request: WebResourceRequest): WebResourceResponse? {
        val url = request.url
        if (url.scheme != "https" || url.host != HOST) return null
        var path = url.path ?: "/"
        if (path == "/__padlab/launch") return serveLaunch()
        if (path.contains("..")) return notFound()
        if (path.endsWith("/")) path += "index.html"

        val name = path.substringAfterLast('/')
        val ext = name.substringAfterLast('.', "").lowercase()
        // Unknown paths without an extension are app routes: give them the app page.
        val asset = open("www$path") ?: if (ext.isEmpty()) open("www/index.html") else null
        if (asset == null) return notFound()
        val (stream, length) = asset
        val type = if (ext.isEmpty()) "text/html" else MIME[ext] ?: "application/octet-stream"
        val headers = baseHeaders().apply {
            put("Cache-Control", if (ext.isEmpty() || ext == "html" || ext == "json") "no-cache" else "max-age=31536000")
            if (length >= 0) put("Content-Length", length.toString())
        }
        return WebResourceResponse(
            type, if (ext in TEXT || ext.isEmpty()) "utf-8" else null, 200, "OK", headers, stream,
        )
    }

    /** Asset stream and its length (−1 when Android stored it compressed and can't tell). */
    private fun open(path: String): Pair<InputStream, Long>? {
        try {
            val fd = context.assets.openFd(path)
            return fd.createInputStream() to fd.length
        } catch (_: IOException) {
            // Compressed or missing: try a plain stream.
        }
        return try {
            context.assets.open(path) to -1L
        } catch (_: IOException) {
            null
        }
    }

    private fun serveLaunch(): WebResourceResponse {
        val file = synchronized(lock) { launch.also { launch = null } }
            ?: return WebResourceResponse(
                "text/plain", "utf-8", 204, "No Content", noStore(), ByteArrayInputStream(ByteArray(0)),
            )
        return try {
            val input = context.contentResolver.openInputStream(file.uri) ?: return notFound()
            WebResourceResponse(
                "application/x-padlab", null, 200, "OK",
                noStore().apply { put("X-Padlab-Name", Uri.encode(file.name)) }, input,
            )
        } catch (e: Exception) {
            Log.w(TAG, "Could not read ${file.uri}", e)
            notFound()
        }
    }

    private fun baseHeaders() = mutableMapOf(
        "Cross-Origin-Opener-Policy" to "same-origin",
        "Cross-Origin-Embedder-Policy" to "require-corp",
        "Cross-Origin-Resource-Policy" to "same-origin",
        "X-Content-Type-Options" to "nosniff",
    )

    private fun noStore() = baseHeaders().apply { put("Cache-Control", "no-store") }

    private fun notFound() = WebResourceResponse(
        "text/plain", "utf-8", 404, "Not Found", noStore(), ByteArrayInputStream("Not found".toByteArray()),
    )
}
