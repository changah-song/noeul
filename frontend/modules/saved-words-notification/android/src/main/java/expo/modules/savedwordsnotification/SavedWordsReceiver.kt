package expo.modules.savedwordsnotification

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// The notification's own taps, swipes and timer, the recap's time, plus a restart of the phone
// or an update of the app. The app itself does not have to be running.
class SavedWordsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.data?.schemeSpecificPart?.toLongOrNull() ?: 0
    when (intent.action) {
      KNOW -> SavedWordsNotifier.answer(context, id, true)
      DONT_KNOW -> SavedWordsNotifier.answer(context, id, false)
      DISMISS -> SavedWordsNotifier.update(context) { it.dismiss() }
      TURN -> SavedWordsNotifier.update(context) { it.next() }
      RECAP -> ReadingRecap.show(context)
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
        SavedWordsNotifier.update(context)
        ReadingRecap.wait(context)
      }
    }
  }

  companion object {
    const val KNOW = "expo.modules.savedwordsnotification.KNOW"
    const val DONT_KNOW = "expo.modules.savedwordsnotification.DONT_KNOW"
    const val DISMISS = "expo.modules.savedwordsnotification.DISMISS"
    const val TURN = "expo.modules.savedwordsnotification.TURN"
    const val RECAP = "expo.modules.savedwordsnotification.RECAP"
  }
}
