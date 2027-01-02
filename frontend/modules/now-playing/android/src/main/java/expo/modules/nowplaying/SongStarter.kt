package expo.modules.nowplaying

import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.MediaMetadata
import android.media.browse.MediaBrowser
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore

/**
 * Plays one song in a music app. In order: through the app's player if it has
 * one open; by waking the app in the background; by opening the app on the
 * song. Each is given a moment, and the next is tried when the song hasn't
 * started. Spotify refuses the first two (checked January 2027), so it is
 * opened at once; on the song itself, it plays it. Android doesn't let Noeul
 * come back in front by itself after that. `onDone` hears once: whether it
 * plays, or the app was opened.
 * Everything happens on the main thread.
 */
internal class SongStarter(
  private val context: Context,
  private val app: String,
  private val title: String,
  private val artist: String,
  private val mediaId: String?,
  private val onDone: (Boolean) -> Unit,
) {
  private val handler = Handler(Looper.getMainLooper())
  private val manager = context.getSystemService(MediaSessionManager::class.java)
  private val listener = ComponentName(context, NowPlayingListener::class.java)
  private var browser: MediaBrowser? = null
  private var done = false

  fun start() {
    if (app !in MUSIC_APPS) return finish(false)
    if (app == SPOTIFY) return openApp()
    val open = session()
    if (open != null && ask(open)) waitForSong(otherwise = ::wake) else wake()
  }

  /** Another song was asked for. */
  fun cancel() = finish(false)

  private fun finish(played: Boolean) {
    if (done) return
    done = true
    handler.removeCallbacksAndMessages(null)
    browser?.disconnect()
    browser = null
    onDone(played)
  }

  private fun session(): MediaController? = try {
    manager.getActiveSessions(listener).firstOrNull { it.packageName == app }
  } catch (_: SecurityException) {
    null
  }

  /** False when the app says it can't be asked for a song. */
  private fun ask(player: MediaController): Boolean {
    val can = player.playbackState?.actions ?: 0L
    val controls = player.transportControls
    when {
      mediaId != null && ':' in mediaId && can and PlaybackState.ACTION_PLAY_FROM_URI != 0L ->
        controls.playFromUri(Uri.parse(mediaId), null)
      mediaId != null && can and PlaybackState.ACTION_PLAY_FROM_MEDIA_ID != 0L ->
        controls.playFromMediaId(mediaId, null)
      can and PlaybackState.ACTION_PLAY_FROM_SEARCH != 0L ->
        controls.playFromSearch("$title $artist", null)
      else -> return false
    }
    return true
  }

  private fun waitForSong(left: Int = CHECKS, otherwise: () -> Unit) {
    if (done) return
    when {
      isOn() -> finish(true)
      left == 0 -> otherwise()
      else -> handler.postDelayed({ waitForSong(left - 1, otherwise) }, CHECK_MS)
    }
  }

  private fun isOn(): Boolean {
    val player = session()
    return player?.playbackState?.state == PlaybackState.STATE_PLAYING &&
      player.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE) == title
  }

  // The service a car or a watch would play the app's music through.
  private fun wake() {
    if (done) return
    val service = context.packageManager
      .queryIntentServices(Intent("android.media.browse.MediaBrowserService").setPackage(app), 0)
      .firstOrNull()?.serviceInfo
    if (service == null || !service.exported) return openApp()
    val giveUp = Runnable { openApp() }
    val connection = object : MediaBrowser.ConnectionCallback() {
      override fun onConnected() {
        handler.removeCallbacks(giveUp)
        val token = browser?.takeIf { it.isConnected }?.sessionToken
        if (token != null && ask(MediaController(context, token))) waitForSong(otherwise = ::openApp) else openApp()
      }

      override fun onConnectionFailed() {
        handler.removeCallbacks(giveUp)
        openApp()
      }
    }
    try {
      browser = MediaBrowser(context, ComponentName(service.packageName, service.name), connection, null)
        .also { it.connect() }
      handler.postDelayed(giveUp, CONNECT_MS)
    } catch (_: RuntimeException) {
      openApp()
    }
  }

  private fun openApp() {
    if (done) return
    val search = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH)
      .putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/audio")
      .putExtra(MediaStore.EXTRA_MEDIA_TITLE, title)
      .putExtra(MediaStore.EXTRA_MEDIA_ARTIST, artist)
      .putExtra(SearchManager.QUERY, "$title $artist")
    val song = mediaId?.takeIf { ':' in it }?.let { Intent(Intent.ACTION_VIEW, Uri.parse(it)) }
    val home = context.packageManager.getLaunchIntentForPackage(app)
    // The song's own page plays it at once; a search may stop at its results.
    finish(listOfNotNull(song, search, home).any { intent ->
      try {
        context.startActivity(intent.setPackage(app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (_: ActivityNotFoundException) {
        false
      } catch (_: SecurityException) {
        false
      }
    })
  }

  private companion object {
    const val SPOTIFY = "com.spotify.music"
    const val CHECK_MS = 250L
    const val CHECKS = 14
    const val CONNECT_MS = 2500L
  }
}
