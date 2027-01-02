package expo.modules.savedwordsnotification

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SavedWordsNotificationModule : Module() {
  private val context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("SavedWordsNotification")

    Function("isEnabled") { SavedWordsStore(context).enabled }

    // False when the phone's settings block the notification.
    Function("isAllowed") { SavedWordsNotifier.allowed(context) }

    AsyncFunction("setEnabled") { enabled: Boolean ->
      SavedWordsNotifier.setEnabled(context, enabled)
      Unit
    }

    // Answers given on the notification that the app hasn't recorded yet.
    AsyncFunction("getAnswers") {
      SavedWordsNotifier.pending(context).map { mapOf("id" to it.id, "known" to it.known, "at" to it.at) }
    }

    AsyncFunction("clearAnswers") { through: Double ->
      SavedWordsNotifier.clearPending(context, through.toLong())
    }

    // The words that may come up, most wanted first, each { id, word, meaning,
    // reading, due } with `due` in milliseconds. Resolves to how many are up today.
    AsyncFunction("setWords") { scope: String, words: List<Map<String, Any?>>, labels: Map<String, String> ->
      val fallback = Labels()
      SavedWordsStore(context).labels = Labels(
        channel = labels["channel"] ?: fallback.channel,
        know = labels["know"] ?: fallback.know,
        dontKnow = labels["dontKnow"] ?: fallback.dontKnow,
        extra = labels["extra"] ?: fallback.extra,
        doneTitle = labels["doneTitle"] ?: fallback.doneTitle,
        doneBody = labels["doneBody"] ?: fallback.doneBody,
      )
      val list = words.mapNotNull { entry ->
        val id = (entry["id"] as? Number)?.toLong() ?: return@mapNotNull null
        val due = (entry["due"] as? Number)?.toLong() ?: 0
        SavedWord(
          id, entry["word"] as? String ?: "", entry["meaning"] as? String ?: "",
          SavedWordsNotifier.today(due), entry["reading"] as? String ?: "",
        )
      }
      SavedWordsNotifier.update(context) { it.withWords(scope, list, it.day) }.today.size
    }

    // ── Where you left off (ReadingRecap.kt) ──

    Function("isRecapEnabled") { ReadingRecap.isEnabled(context) }

    Function("isRecapAllowed") { ReadingRecap.allowed(context) }

    AsyncFunction("setRecapEnabled") { enabled: Boolean ->
      ReadingRecap.setEnabled(context, enabled)
      Unit
    }

    // { title, body, action, channel, link } to show once at `at`, in milliseconds.
    AsyncFunction("setRecap") { texts: Map<String, String>, at: Double ->
      ReadingRecap.set(context, texts, at.toLong())
      Unit
    }

    AsyncFunction("clearRecap") {
      ReadingRecap.clear(context)
      Unit
    }

    // Draws it again, with a fresh tap link.
    AsyncFunction("refresh") {
      SavedWordsNotifier.update(context)
      Unit
    }
  }
}
