package com.diskleaf.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
  companion object {
    private const val STORAGE_PERMISSION_REQUEST_CODE = 1001
  }

  private var webViewRef: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    requestStoragePermissionsIfNeeded()
  }

  @SuppressLint("JavascriptInterface")
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = webView
    webView.addJavascriptInterface(DiskLeafAndroidBridge(), "DiskLeafAndroid")
  }

  private fun requestStoragePermissionsIfNeeded() {
    val permissions = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      arrayOf(Manifest.permission.READ_MEDIA_IMAGES)
    } else if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.Q) {
      arrayOf(
        Manifest.permission.READ_EXTERNAL_STORAGE,
        Manifest.permission.WRITE_EXTERNAL_STORAGE
      )
    } else {
      arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
    }

    val missing = permissions.filter {
      ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
    }

    if (missing.isNotEmpty()) {
      ActivityCompat.requestPermissions(
        this,
        missing.toTypedArray(),
        STORAGE_PERMISSION_REQUEST_CODE
      )
    }
  }

  private fun resolveTreeUriToPath(treeUri: Uri): String? {
    val docId = DocumentsContract.getTreeDocumentId(treeUri) ?: return null
    val parts = docId.split(":", limit = 2)
    val volume = parts.getOrNull(0) ?: return null
    val relPath = parts.getOrNull(1)?.trimStart('/') ?: ""
    return if (volume.equals("primary", ignoreCase = true)) {
      val base = Environment.getExternalStorageDirectory().absolutePath
      if (relPath.isEmpty()) base else "$base/$relPath"
    } else if (volume.isNotEmpty()) {
      if (relPath.isEmpty()) "/storage/$volume" else "/storage/$volume/$relPath"
    } else {
      null
    }
  }

  private fun deliverPickedFolder(path: String?) {
    val jsArg = if (path != null) JSONObject.quote(path) else "null"
    webViewRef?.post {
      webViewRef?.evaluateJavascript(
        "window.__onDiskleafFolderPicked && window.__onDiskleafFolderPicked($jsArg);",
        null
      )
    }
  }

  inner class DiskLeafAndroidBridge {
    @JavascriptInterface
    fun pickFolder() {
      runOnUiThread {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {
          Toast.makeText(
            this@MainActivity,
            "Please allow 'All files access' so DiskLeaf can open folders in storage.",
            Toast.LENGTH_LONG
          ).show()
          try {
            val settingsIntent = Intent(
              Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
              Uri.parse("package:$packageName")
            )
            startActivity(settingsIntent)
          } catch (_: Exception) {
            startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
          }
          deliverPickedFolder(null)
          return@runOnUiThread
        }

        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
          addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION or
              Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
              Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
          )
        }
        launchActivityForResult(intent) { result ->
          if (result?.resultCode == Activity.RESULT_OK) {
            val uri = result.data?.data
            if (uri != null) {
              try {
                contentResolver.takePersistableUriPermission(
                  uri,
                  Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                )
              } catch (_: Exception) {
                // Ignore if provider does not support persistable permissions
              }
              val resolved = resolveTreeUriToPath(uri)
              if (resolved == null) {
                Toast.makeText(
                  this@MainActivity,
                  "Unsupported storage provider. Please select a folder from Internal Storage.",
                  Toast.LENGTH_LONG
                ).show()
              }
              deliverPickedFolder(resolved)
              return@launchActivityForResult
            }
          }
          deliverPickedFolder(null)
        }
      }
    }
  }
}
