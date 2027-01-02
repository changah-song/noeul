package expo.modules.nowplaying

import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The song another app is playing, once the user has given access to it. */
class NowPlayingModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var nowPlaying: NowPlaying? = null
  private var songStarter: SongStarter? = null

  override fun definition() = ModuleDefinition {
    Name("NoeulNowPlaying")
    Events("onChange")

    Function("hasAccess") { hasAccess() }
    Function("openAccessSettings") { openAccessSettings() }

    // Each answers with what is on now.
    AsyncFunction("start") {
      if (!hasAccess()) {
        release()
        return@AsyncFunction null
      }
      val follower = nowPlaying ?: NowPlaying(context) { send() }.also { nowPlaying = it }
      follower.start()
      follower.snapshot()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("stop") { release() }.runOnQueue(Queues.MAIN)

    AsyncFunction("play") { nowPlaying?.play(); Unit }.runOnQueue(Queues.MAIN)
    AsyncFunction("pause") { nowPlaying?.pause(); Unit }.runOnQueue(Queues.MAIN)
    AsyncFunction("seek") { ms: Double -> nowPlaying?.seek(ms.toLong()); Unit }.runOnQueue(Queues.MAIN)
    AsyncFunction("openPlayer") { app: String? -> openPlayer(app) }.runOnQueue(Queues.MAIN)

    Function("isInstalled") { app: String -> isInstalled(app) }
    // The ones on this phone, for the user to choose from.
    Function("installedApps") {
      MUSIC_APPS.filterKeys(::isInstalled).map { (app, name) -> mapOf("app" to app, "appName" to name) }
    }
    AsyncFunction("appIcon") { app: String -> if (isInstalled(app)) AppIcon.read(context, app) else null }
    AsyncFunction("playSong") { app: String, title: String, artist: String, mediaId: String?, promise: Promise ->
      songStarter?.cancel()
      songStarter = SongStarter(context, app, title, artist, mediaId) { promise.resolve(it) }.also { it.start() }
    }.runOnQueue(Queues.MAIN)

    OnDestroy { Handler(Looper.getMainLooper()).post { songStarter?.cancel(); release() } }
  }

  private fun send() = sendEvent("onChange", mapOf("song" to nowPlaying?.snapshot()))

  private fun release() {
    nowPlaying?.stop()
    nowPlaying = null
  }

  private fun isInstalled(app: String) =
    app in MUSIC_APPS && context.packageManager.getLaunchIntentForPackage(app) != null

  private fun listener() = ComponentName(context, NowPlayingListener::class.java)

  private fun hasAccess(): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      return context.getSystemService(NotificationManager::class.java)
        .isNotificationListenerAccessGranted(listener())
    }
    val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
    return enabled.split(':').any { ComponentName.unflattenFromString(it) == listener() }
  }

  // Noeul's own switch (Android 11); before that, the list of every app's.
  private fun openAccessSettings(): Boolean {
    val own = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listener().flattenToString())
    } else {
      null
    }
    return listOfNotNull(own, Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)).any(::open)
  }

  private fun openPlayer(named: String?): Boolean {
    val app = nowPlaying?.app ?: named?.takeIf { it in MUSIC_APPS } ?: return false
    return context.packageManager.getLaunchIntentForPackage(app)?.let(::open) ?: false
  }

  private fun open(intent: Intent): Boolean = try {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
  } catch (_: ActivityNotFoundException) {
    false
  }
}
