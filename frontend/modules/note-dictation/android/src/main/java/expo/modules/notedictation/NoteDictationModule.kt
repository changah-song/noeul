package expo.modules.notedictation

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Speaking a note instead of typing it, through the phone's own speech
 * recogniser. One stretch of speech at a time: it stops by itself after a
 * pause, and JS adds what was said to the note.
 *
 * `onDictation` events: { type: "partial" | "final", text }, { type: "level",
 * level: 0..1 }, { type: "end" }, { type: "error", reason: "permission" |
 * "network" | "language" | "failed" }. Every start ends in one "end" or "error".
 */
class NoteDictationModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var recognizer: SpeechRecognizer? = null

  override fun definition() = ModuleDefinition {
    Name("NoteDictation")
    Events("onDictation")

    Function("isAvailable") {
      appContext.reactContext?.let { SpeechRecognizer.isRecognitionAvailable(it) } ?: false
    }

    AsyncFunction("start") { language: String ->
      start(language)
    }.runOnQueue(Queues.MAIN)

    // Keeps what has been said so far: a "final" still follows.
    AsyncFunction("stop") {
      recognizer?.stopListening()
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("cancel") {
      release()
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      Handler(Looper.getMainLooper()).post { release() }
    }
  }

  private fun release() {
    recognizer?.destroy()
    recognizer = null
  }

  private fun send(type: String, vararg rest: Pair<String, Any>) {
    sendEvent("onDictation", mapOf("type" to type, *rest))
  }

  private fun start(language: String) {
    release()
    val next = SpeechRecognizer.createSpeechRecognizer(context)
    recognizer = next
    next.setRecognitionListener(object : RecognitionListener {
      // Events of a recogniser already let go are of no interest.
      private val current get() = recognizer === next

      override fun onPartialResults(results: Bundle?) {
        if (current) textOf(results)?.let { send("partial", "text" to it) }
      }

      override fun onResults(results: Bundle?) {
        if (!current) return
        textOf(results)?.let { send("final", "text" to it) }
        release()
        send("end")
      }

      override fun onError(error: Int) {
        if (!current) return
        release()
        when (error) {
          // Nothing was said, or nothing was made out: just stop.
          SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> send("end")
          SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> send("error", "reason" to "permission")
          SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER ->
            send("error", "reason" to "network")
          ERROR_LANGUAGE_NOT_SUPPORTED, ERROR_LANGUAGE_UNAVAILABLE -> send("error", "reason" to "language")
          else -> send("error", "reason" to "failed")
        }
      }

      override fun onRmsChanged(rmsdB: Float) {
        // Roughly -2 (silence) to 10 (loud).
        if (current) send("level", "level" to ((rmsdB + 2f) / 12f).coerceIn(0f, 1f).toDouble())
      }

      override fun onReadyForSpeech(params: Bundle?) = Unit
      override fun onBeginningOfSpeech() = Unit
      override fun onBufferReceived(buffer: ByteArray?) = Unit
      override fun onEndOfSpeech() = Unit
      override fun onEvent(eventType: Int, params: Bundle?) = Unit
    })
    next.startListening(
      Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
        .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
    )
  }

  private fun textOf(results: Bundle?): String? =
    results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()?.takeIf { it.isNotEmpty() }

  private companion object {
    // SpeechRecognizer's own names for these came with Android 12.
    const val ERROR_LANGUAGE_NOT_SUPPORTED = 12
    const val ERROR_LANGUAGE_UNAVAILABLE = 13
  }
}
