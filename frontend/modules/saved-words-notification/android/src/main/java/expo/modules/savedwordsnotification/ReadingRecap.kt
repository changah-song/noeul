package expo.modules.savedwordsnotification

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

// The other notification: where the reader left off in a book, once, the day
// after. The app hands over what it says and when, and takes it back as soon as
// something is read; this only waits, also through a restart of the phone.
internal object ReadingRecap {
  private const val CHANNEL_ID = "reading_recap"
  private const val NOTIFICATION_ID = 5106
  // A phone that was off at the time still shows it within this long.
  private const val LATE_MS = 6 * 60 * 60 * 1000L
  private val FIELDS = listOf("title", "body", "action", "channel", "link")

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences("reading_recap", Context.MODE_PRIVATE)

  fun isEnabled(context: Context) = prefs(context).getBoolean("enabled", false)

  fun setEnabled(context: Context, enabled: Boolean) {
    prefs(context).edit().putBoolean("enabled", enabled).apply()
    if (!enabled) clear(context)
  }

  fun allowed(context: Context): Boolean {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return false
    val channel = manager.getNotificationChannelCompat(CHANNEL_ID) ?: return true
    return channel.importance != NotificationManagerCompat.IMPORTANCE_NONE
  }

  fun set(context: Context, texts: Map<String, String>, at: Long) {
    prefs(context).edit().apply {
      FIELDS.forEach { putString(it, texts[it].orEmpty()) }
      putLong("at", at)
    }.apply()
    wait(context)
  }

  fun clear(context: Context) {
    prefs(context).edit().apply { FIELDS.forEach { remove(it) } }.remove("at").apply()
    alarms(context).cancel(alarm(context))
    NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
  }

  // Sets the alarm, again after a restart or an update, which lose it.
  fun wait(context: Context) {
    val at = prefs(context).getLong("at", 0)
    if (at == 0L || !isEnabled(context)) return
    alarms(context).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, maxOf(at, System.currentTimeMillis()), alarm(context))
  }

  fun show(context: Context) {
    val saved = prefs(context)
    val at = saved.getLong("at", 0)
    val now = System.currentTimeMillis()
    if (at == 0L || !isEnabled(context)) return
    // The clock was set back.
    if (now < at - 60_000) return wait(context)
    // Shown once, whatever happens next.
    saved.edit().remove("at").apply()
    val manager = NotificationManagerCompat.from(context)
    if (now > at + LATE_MS || !manager.areNotificationsEnabled()) return
    val text = { key: String -> saved.getString(key, "").orEmpty() }
    createChannel(context, text("channel"))
    val open = open(context, text("link"))
    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.drawable.saved_words_icon)
      .setColor(0xFF202631.toInt())
      .setContentTitle(text("title"))
      .setContentText(text("body"))
      .setStyle(NotificationCompat.BigTextStyle().bigText(text("body")))
      .setContentIntent(open)
      .addAction(0, text("action"), open)
      // Its own group: beside the saved words it would be folded away.
      .setGroup(CHANNEL_ID)
      .setAutoCancel(true)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_DEFAULT)
      .build()
    try {
      manager.notify(NOTIFICATION_ID, notification)
    } catch (_: SecurityException) {
      // The permission went away between the check and here.
    }
  }

  private fun createChannel(context: Context, name: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    // Creating it again only renames it, so the name follows the app's language.
    (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(
      NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_DEFAULT).apply { setShowBadge(false) },
    )
  }

  private fun alarms(context: Context) = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

  private fun alarm(context: Context): PendingIntent = PendingIntent.getBroadcast(
    context, 0, Intent(context, SavedWordsReceiver::class.java).setAction(SavedWordsReceiver.RECAP),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  private fun open(context: Context, link: String): PendingIntent = PendingIntent.getActivity(
    context, 0,
    Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )
}
