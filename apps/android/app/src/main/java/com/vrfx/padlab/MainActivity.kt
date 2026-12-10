package com.vrfx.padlab

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.OpenableColumns
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast

/**
 * PADLAB for Android (W17). One full-screen WebView running the bundled PADLAB.Web build — every screen, the
 * C++ engine (WebAssembly in an AudioWorklet) and the sound library — plus the Android pieces a browser tab
 * doesn't have: Save to…, Open with PADLAB, printing, immersive full screen and keeping the screen awake.
 */
class MainActivity : Activity() {

    companion object {
        private const val REQ_OPEN = 7301
        private const val TAG = "PADLAB"
    }

    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var server: AppAssetServer
    private lateinit var bridge: PadlabBridge
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var printView: WebView? = null
    private var lastBack = 0L
    private var pageReady = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        server = AppAssetServer(this)

        root = FrameLayout(this).apply { setBackgroundColor(0xFF050506.toInt()) }
        web = WebView(this).apply { setBackgroundColor(0xFF050506.toInt()) }
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        keepClearOfCameraCutout()
        goFullscreen()

        // chrome://inspect on a PC can attach to PADLAB over USB for troubleshooting.
        WebView.setWebContentsDebuggingEnabled(true)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
            setSupportZoom(false) // PADLAB has its own pad zoom; pinch belongs to the app
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = false
            textZoom = 100
            offscreenPreRaster = true
            userAgentString = "$userAgentString PADLAB-Android"
        }

        bridge = PadlabBridge(this, web)
        web.addJavascriptInterface(bridge, "PadlabAndroid")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                server.handle(request)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == AppAssetServer.HOST) return false
                // Credits, licences and other outside links open in the browser.
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                } catch (_: ActivityNotFoundException) {
                    Toast.makeText(this@MainActivity, R.string.no_app, Toast.LENGTH_SHORT).show()
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                pageReady = true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // The web side crashed (or Android reclaimed it): start fresh. Autosave brings the song back.
                Log.w(TAG, "Renderer gone (crash=${detail.didCrash()}); restarting")
                root.removeView(web)
                web.destroy()
                recreate()
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams,
            ): Boolean = openFiles(callback, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)

            override fun onPermissionRequest(request: PermissionRequest) {
                request.deny() // no camera/microphone yet (recording is W16)
            }

            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                Log.d(TAG, "${message.message()} (${message.sourceId()}:${message.lineNumber()})")
                return true
            }
        }

        handleIntent(intent)
        web.loadUrl(AppAssetServer.START_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    /** "Open with PADLAB": keep the song for the web app (it collects it from /__padlab/launch). */
    private fun handleIntent(intent: Intent?) {
        val uri = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data ?: return
        server.setLaunchFile(AppAssetServer.LaunchFile(uri, displayName(uri) ?: uri.lastPathSegment ?: "Song.padlab"))
        if (pageReady) web.evaluateJavascript("window.dispatchEvent(new Event('padlab-launch'))", null)
    }

    private fun displayName(uri: Uri): String? = try {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
    } catch (_: Exception) {
        null
    }

    private fun openFiles(callback: ValueCallback<Array<Uri>>, multiple: Boolean): Boolean {
        fileCallback?.onReceiveValue(null)
        fileCallback = callback
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            if (multiple) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        return try {
            startActivityForResult(intent, REQ_OPEN)
            true
        } catch (_: ActivityNotFoundException) {
            fileCallback = null
            false
        }
    }

    @Deprecated("Activity result API kept simple: no AndroidX dependency")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        when (requestCode) {
            REQ_OPEN -> {
                val uris = if (resultCode != RESULT_OK || data == null) null else {
                    data.clipData?.let { c -> Array(c.itemCount) { c.getItemAt(it).uri } }
                        ?: data.data?.let { arrayOf(it) }
                }
                fileCallback?.onReceiveValue(uris)
                fileCallback = null
            }
            PadlabBridge.REQ_SAVE -> bridge.onSaveResult(resultCode, data)
            else -> @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
        }
    }

    /** NOTEBOOK → PRINT / PDF: Android's print dialog, which also offers Save as PDF. */
    fun printHtml(title: String, html: String) {
        val view = WebView(this)
        printView = view
        view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(v: WebView, url: String) {
                val pm = getSystemService(PRINT_SERVICE) as PrintManager
                pm.print(title, v.createPrintDocumentAdapter(title), PrintAttributes.Builder().build())
            }
        }
        view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    /** Back: first press acts like Esc in PADLAB (closes a dialog or menu); a second press within 2 s leaves. */
    @Deprecated("Also handles back on Android 10–12")
    override fun onBackPressed() {
        val now = SystemClock.uptimeMillis()
        if (now - lastBack < 2000) {
            moveTaskToBack(true)
            return
        }
        lastBack = now
        web.evaluateJavascript(
            "(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}))",
            null,
        )
        Toast.makeText(this, R.string.back_again, Toast.LENGTH_SHORT).show()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) goFullscreen()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        printView?.destroy()
        if (::web.isInitialized && web.parent != null) {
            root.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    /** Immersive: PADLAB gets the whole screen; swipe from an edge to see Android's bars for a moment. */
    private fun goFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.apply {
                hide(WindowInsets.Type.systemBars())
                systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
        }
    }

    /** Keeps PADLAB's header out from under the Tab S8 Ultra's camera notch. */
    private fun keepClearOfCameraCutout() {
        root.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val c = insets.getInsets(WindowInsets.Type.displayCutout())
                v.setPadding(c.left, c.top, c.right, c.bottom)
            } else {
                val c = insets.displayCutout
                v.setPadding(c?.safeInsetLeft ?: 0, c?.safeInsetTop ?: 0, c?.safeInsetRight ?: 0, c?.safeInsetBottom ?: 0)
            }
            insets
        }
    }
}
