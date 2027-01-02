package expo.modules.nowplaying

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock

/**
 * Follows the song a music app is playing: what it is, and where in it we
 * are. Everything happens on the main thread.
 */
internal class NowPlaying(private val context: Context, private val onChange: () -> Unit) {
  private data class Track(
    val app: String, val title: String, val artist: String, val album: String, val durationMs: Long,
    // The app's own name for the song, to ask it for this one again.
    val mediaId: String?,
  )

  private val handler = Handler(Looper.getMainLooper())
  private val manager = context.getSystemService(MediaSessionManager::class.java)
  private val listener = ComponentName(context, NowPlayingListener::class.java)
  private var sessions = emptyList<Pair<MediaController, MediaController.Callback>>()
  private var controller: MediaController? = null
  private var track: Track? = null
  private var art: SongArt? = null
  // The picture often comes a moment after the title.
  private var artFrom: Bitmap? = null
  private var started = false

  private val sessionsChanged =
    MediaSessionManager.OnActiveSessionsChangedListener { watch(it.orEmpty()) }

  fun start() {
    if (started) return
    try {
      manager.addOnActiveSessionsChangedListener(sessionsChanged, listener, handler)
      started = true
      watch(manager.getActiveSessions(listener))
    } catch (_: SecurityException) {
      // Access was taken away just now.
      stop()
    }
  }

  fun stop() {
    if (started) manager.removeOnActiveSessionsChangedListener(sessionsChanged)
    started = false
    sessions.forEach { (session, callback) -> session.unregisterCallback(callback) }
    sessions = emptyList()
    controller = null
    track = null
    art = null
    artFrom = null
  }

  private fun watch(controllers: List<MediaController>) {
    sessions.forEach { (session, callback) -> session.unregisterCallback(callback) }
    sessions = controllers.filter { it.packageName in MUSIC_APPS }.map { session ->
      val callback = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) = choose()
        override fun onPlaybackStateChanged(state: PlaybackState?) = choose()
      }
      session.registerCallback(callback, handler)
      session to callback
    }
    choose()
  }

  // The app that is playing; else the one followed so far; else the first with a song.
  private fun choose() {
    val withSong = sessions.map { it.first }.filter { !titleOf(it.metadata).isNullOrBlank() }
    controller = withSong.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING }
      ?: withSong.firstOrNull { it.sessionToken == controller?.sessionToken }
      ?: withSong.firstOrNull()
    val metadata = controller?.metadata
    val next = metadata?.let {
      Track(
        controller!!.packageName,
        titleOf(it).orEmpty(),
        (it.getString(MediaMetadata.METADATA_KEY_ARTIST)
          ?: it.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)).orEmpty(),
        it.getString(MediaMetadata.METADATA_KEY_ALBUM).orEmpty(),
        it.getLong(MediaMetadata.METADATA_KEY_DURATION),
        it.getString(MediaMetadata.METADATA_KEY_MEDIA_ID),
      )
    }
    if (next != track) {
      track = next
      art = null
      artFrom = null
    }
    val picture = metadata?.let(SongArtMaker::bitmap)
    if (next != null && picture != null && artFrom?.let { it === picture || it.sameAs(picture) } != true) {
      artFrom = picture
      art = SongArtMaker.make(context, picture, "${next.title}|${next.artist}|${next.album}")
    }
    onChange()
  }

  private fun titleOf(metadata: MediaMetadata?) = metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)

  /** What is on now, as the app's JavaScript gets it, or null when nothing is. */
  fun snapshot(): Map<String, Any?>? {
    val song = track ?: return null
    val state = controller?.playbackState
    val playing = state?.state == PlaybackState.STATE_PLAYING || state?.state == PlaybackState.STATE_BUFFERING
    val sinceReport = state?.let { SystemClock.elapsedRealtime() - it.lastPositionUpdateTime } ?: 0L
    // Players only report changes; in between, the position runs on the clock.
    val position = when {
      state == null -> 0L
      state.state != PlaybackState.STATE_PLAYING -> state.position
      else -> state.position + (sinceReport * state.playbackSpeed).toLong()
    }
    return mapOf(
      "app" to song.app,
      "appName" to MUSIC_APPS[song.app],
      "title" to song.title,
      "artist" to song.artist,
      "mediaId" to song.mediaId,
      "durationMs" to song.durationMs.toDouble(),
      "playing" to playing,
      "moving" to (state?.state == PlaybackState.STATE_PLAYING),
      "speed" to (state?.playbackSpeed ?: 1f).toDouble(),
      "positionMs" to position.toDouble(),
      "pausedForMs" to (if (playing) 0L else sinceReport.coerceAtLeast(0L)).toDouble(),
      "art" to art?.uri,
      "color" to art?.color,
    )
  }

  fun play() = controller?.transportControls?.play()
  fun pause() = controller?.transportControls?.pause()
  fun seek(ms: Long) = controller?.transportControls?.seekTo(ms)
  val app get() = controller?.packageName
}
