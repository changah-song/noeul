package expo.modules.savedwordsnotification

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// What the notification keeps between runs. The app's database stays the
// app's: answers wait here until it next runs and records them as reviews.

internal data class Labels(
  val channel: String = "Saved words",
  val know: String = "I know this",
  val dontKnow: String = "I don't know this",
  val extra: String = "Extra study",
  val doneTitle: String = "Today's words are done",
  val doneBody: String = "Tap to keep reading",
)

internal data class PendingAnswer(val id: Long, val known: Boolean, val at: Long)

internal class SavedWordsStore(context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences("saved_words_notification", Context.MODE_PRIVATE)

  var enabled: Boolean
    get() = prefs.getBoolean("enabled", false)
    set(value) = prefs.edit().putBoolean("enabled", value).apply()

  var labels: Labels
    get() = read("labels")?.let {
      Labels(
        it.getString("channel"), it.getString("know"), it.getString("dontKnow"),
        it.optString("extra", Labels().extra),
        it.getString("doneTitle"), it.getString("doneBody"),
      )
    } ?: Labels()
    set(value) = write(
      "labels",
      JSONObject()
        .put("channel", value.channel).put("know", value.know).put("dontKnow", value.dontKnow)
        .put("extra", value.extra)
        .put("doneTitle", value.doneTitle).put("doneBody", value.doneBody),
    )

  var state: DayWords
    get() = read("state")?.let { json ->
      DayWords(
        scope = json.getString("scope"),
        day = json.getLong("day"),
        queue = words(json.getJSONArray("queue")),
        today = words(json.getJSONArray("today")),
        answers = json.getJSONObject("answers").let { a -> a.keys().asSequence().associate { it.toLong() to a.getBoolean(it) } },
        currentId = if (json.has("currentId")) json.getLong("currentId") else null,
        shownDay = json.getJSONObject("shownDay").let { s -> s.keys().asSequence().associate { it.toLong() to s.getLong(it) } },
        dismissedDay = json.getLong("dismissedDay"),
      )
    } ?: DayWords()
    set(value) = write(
      "state",
      JSONObject()
        .put("scope", value.scope)
        .put("day", value.day)
        .put("queue", json(value.queue))
        .put("today", json(value.today))
        .put("answers", JSONObject().apply { value.answers.forEach { (id, known) -> put(id.toString(), known) } })
        .apply { value.currentId?.let { put("currentId", it) } }
        .put("shownDay", JSONObject().apply { value.shownDay.forEach { (id, day) -> put(id.toString(), day) } })
        .put("dismissedDay", value.dismissedDay),
    )

  var pending: List<PendingAnswer>
    get() = read("pending")?.getJSONArray("items")?.let { items ->
      (0 until items.length()).map { items.getJSONObject(it) }
        .map { PendingAnswer(it.getLong("id"), it.getBoolean("known"), it.getLong("at")) }
    } ?: emptyList()
    set(value) = write(
      "pending",
      JSONObject().put(
        "items",
        JSONArray().apply { value.forEach { put(JSONObject().put("id", it.id).put("known", it.known).put("at", it.at)) } },
      ),
    )

  // Unreadable (an older shape) counts as empty: the app fills it again.
  private fun read(key: String): JSONObject? =
    prefs.getString(key, null)?.let { runCatching { JSONObject(it) }.getOrNull() }

  private fun write(key: String, value: JSONObject) = prefs.edit().putString(key, value.toString()).apply()

  private fun json(words: List<SavedWord>) = JSONArray().apply {
    words.forEach {
      put(JSONObject().put("id", it.id).put("word", it.word).put("meaning", it.meaning).put("dueDay", it.dueDay).put("reading", it.reading))
    }
  }

  private fun words(array: JSONArray) = (0 until array.length()).map { array.getJSONObject(it) }
    .map { SavedWord(it.getLong("id"), it.getString("word"), it.getString("meaning"), it.getLong("dueDay"), it.optString("reading")) }
}
