package expo.modules.savedwordsnotification

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.text.SpannableString
import android.text.Spanned
import android.text.style.RelativeSizeSpan
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.util.Calendar
import java.util.TimeZone

// The one notification: a saved word, silent, staying in the shade (Android lets
// it be swiped away, and it is put straight back). Opened, it adds the meaning
// and the two answers. Changes come from a tap, from the app,
// or from an alarm every few hours and each new day.
internal object SavedWordsNotifier {
  // Not "low": those sit in the silent group at the bottom of the shade. The
  // channel itself has no sound or vibration. Its level can't be raised once
  // made, hence the second name.
  private const val CHANNEL_ID = "saved_words_top"
  private const val OLD_CHANNEL_ID = "saved_words"
  private const val NOTIFICATION_ID = 5105
  private const val TURN_MS = 3 * 60 * 60 * 1000L
  // A new day's words wait for the morning rather than appearing at midnight.
  private const val DAY_STARTS_AT_HOUR = 5

  // Receivers run on the main thread and the app's calls on another.
  private val lock = Any()

  fun today(now: Long = System.currentTimeMillis()): Long {
    val shifted = now - DAY_STARTS_AT_HOUR * 60 * 60 * 1000L
    return Math.floorDiv(shifted + TimeZone.getDefault().getOffset(shifted), 24 * 60 * 60 * 1000L)
  }

  fun allowed(context: Context): Boolean {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return false
    val channel = manager.getNotificationChannelCompat(CHANNEL_ID) ?: return true
    return channel.importance != NotificationManagerCompat.IMPORTANCE_NONE
  }

  fun update(context: Context, change: (DayWords) -> DayWords = { it }): DayWords = synchronized(lock) {
    val store = SavedWordsStore(context)
    val state = change(store.state.onDay(today()))
    store.state = state
    show(context, store, state)
    state
  }

  fun answer(context: Context, id: Long, known: Boolean) = synchronized(lock) {
    update(context) { state ->
      val next = state.answer(id, known)
      if (next != state) {
        val store = SavedWordsStore(context)
        store.pending = store.pending + PendingAnswer(id, known, System.currentTimeMillis())
      }
      next
    }
  }

  fun setEnabled(context: Context, enabled: Boolean) = synchronized(lock) {
    val store = SavedWordsStore(context)
    store.enabled = enabled
    // Turned on again after a swipe means they want it back now.
    update(context) { if (enabled) it.copy(dismissedDay = -1) else it }
  }

  fun pending(context: Context): List<PendingAnswer> = synchronized(lock) { SavedWordsStore(context).pending }

  fun clearPending(context: Context, through: Long) = synchronized(lock) {
    val store = SavedWordsStore(context)
    store.pending = store.pending.filter { it.at > through }
  }

  private fun show(context: Context, store: SavedWordsStore, state: DayWords) {
    val manager = NotificationManagerCompat.from(context)
    if (!store.enabled) {
      manager.cancel(NOTIFICATION_ID)
      alarms(context).cancel(broadcast(context, SavedWordsReceiver.TURN))
      return
    }
    setNextTurn(context)
    val word = state.current
    if (state.dismissed || (word == null && !state.finished)) {
      manager.cancel(NOTIFICATION_ID)
      return
    }
    if (!manager.areNotificationsEnabled()) return
    val labels = store.labels
    createChannel(context, labels)
    val builder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.drawable.saved_words_icon)
      .setColor(0xFF202631.toInt())
      .setContentIntent(openBook(context, word?.id ?: 0))
      .setDeleteIntent(broadcast(context, SavedWordsReceiver.DISMISS))
      .setCategory(NotificationCompat.CATEGORY_STATUS)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setPriority(NotificationCompat.PRIORITY_DEFAULT)
      .setSound(null)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setOngoing(word != null)
    if (word == null) {
      builder.setContentTitle(labels.doneTitle).setContentText(labels.doneBody)
    } else {
      val count = if (state.extra) labels.extra else "${state.position} / ${state.today.size}"
      builder
        .setContentTitle(titled(word))
        .setStyle(NotificationCompat.DecoratedCustomViewStyle())
        .setCustomContentView(wordRow(context, R.layout.saved_words_closed, word, count))
        .setCustomBigContentView(openedView(context, word, count, labels))
    }
    try {
      manager.notify(NOTIFICATION_ID, builder.build())
    } catch (_: SecurityException) {
      // The permission went away between the check and here.
    }
  }

  // 竹子 zhú zi: the pinyin after the word, smaller.
  private fun titled(word: SavedWord): CharSequence {
    if (word.reading.isEmpty()) return word.word
    return SpannableString("${word.word}  ${word.reading}").apply {
      setSpan(RelativeSizeSpan(0.78f), word.word.length, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
  }

  private fun wordRow(context: Context, layout: Int, word: SavedWord, count: String) =
    RemoteViews(context.packageName, layout).apply {
      setTextViewText(R.id.saved_words_word, titled(word))
      setTextViewText(R.id.saved_words_count, count)
    }

  private fun openedView(context: Context, word: SavedWord, count: String, labels: Labels) =
    wordRow(context, R.layout.saved_words_open, word, count).apply {
      setTextViewText(R.id.saved_words_meaning, word.meaning)
      setContentDescription(R.id.saved_words_dont_know, labels.dontKnow)
      setContentDescription(R.id.saved_words_know, labels.know)
      setOnClickPendingIntent(R.id.saved_words_dont_know, broadcast(context, SavedWordsReceiver.DONT_KNOW, word.id))
      setOnClickPendingIntent(R.id.saved_words_know, broadcast(context, SavedWordsReceiver.KNOW, word.id))
    }

  private fun createChannel(context: Context, labels: Labels) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    // Creating it again only renames it, so the name follows the app's language.
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.deleteNotificationChannel(OLD_CHANNEL_ID)
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, labels.channel, NotificationManager.IMPORTANCE_DEFAULT).apply {
        setShowBadge(false)
        setSound(null, null)
        enableVibration(false)
      },
    )
  }

  private fun alarms(context: Context) = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

  // Inexact and without waking the phone: it only has to be right by the time
  // someone looks.
  private fun setNextTurn(context: Context) {
    val now = System.currentTimeMillis()
    val morning = Calendar.getInstance().apply {
      timeInMillis = now
      set(Calendar.HOUR_OF_DAY, DAY_STARTS_AT_HOUR)
      set(Calendar.MINUTE, 1)
      set(Calendar.SECOND, 0)
      if (timeInMillis <= now) add(Calendar.DAY_OF_YEAR, 1)
    }.timeInMillis
    alarms(context).set(AlarmManager.RTC, minOf(now + TURN_MS, morning), broadcast(context, SavedWordsReceiver.TURN))
  }

  private fun broadcast(context: Context, action: String, id: Long = 0): PendingIntent {
    // The id is in the address too: intents that differ only in extras share
    // one PendingIntent, and an old button would then answer a new word.
    val intent = Intent(context, SavedWordsReceiver::class.java)
      .setAction(action)
      .setData(Uri.parse("noeul-words:$id"))
    return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  // `n` marks this showing of the notification, so the app can tell a fresh
  // tap from Android handing it the same launch link again (see
  // services/savedWordsNotification.js).
  private fun openBook(context: Context, id: Long): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("noeul://saved-word/$id?n=${System.currentTimeMillis()}"))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }
}
