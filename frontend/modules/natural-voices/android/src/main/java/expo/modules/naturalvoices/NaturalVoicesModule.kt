package expo.modules.naturalvoices

import android.net.Uri
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

internal class PieceRecord : Record {
  @Field val start: Int = 0
  @Field val text: String = ""
  // [start, end, from, to] per word; empty when the engine times words itself.
  @Field val words: List<List<Double>> = emptyList()
}

internal class SpeechRecord : Record {
  @Field val id: Int = 0
  // The engine ("neutts") and its installed folder ("neutts-1").
  @Field val engine: String = ""
  @Field val pack: String = ""
  @Field val voice: String = ""
  @Field val language: String = ""
  @Field val pieces: List<PieceRecord> = emptyList()
  @Field val rate: Float = 1f
  @Field val pitch: Float = 1f
  @Field val pauseMs: Int = 0
}

// Listen mode's natural voices: speech made on the phone from a voice pack the
// reader downloaded once, with no network. The JS side is
// services/naturalVoices.js.
class NaturalVoicesModule : Module() {
  private val speaker = lazy { Speaker() }
  private val packs by lazy {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    VoicePacks(File(context.noBackupFilesDir, "voices"))
  }

  override fun definition() = ModuleDefinition {
    Name("NaturalVoices")

    Events("onWord")

    Function("supportedEngines") { Engines.supported }

    Function("isInstalled") { pack: String -> packs.isInstalled(pack) }

    // Resolves once the pack is ready; rejects when the file is damaged or
    // there is no room. The downloaded file is gone either way.
    AsyncFunction("install") { engine: String, pack: String, zipUri: String, sha256: String ->
      val zip = File(requireNotNull(Uri.parse(zipUri).path) { "No file at $zipUri" })
      if (speaker.isInitialized()) speaker.value.closePack(engine)
      packs.install(pack, zip, sha256)
    }

    AsyncFunction("remove") { engine: String, pack: String ->
      if (speaker.isInitialized()) speaker.value.closePack(engine)
      packs.remove(pack)
    }

    // Resolves { outcome: 'finish' | 'cancel' | 'error', at } when the speech
    // ends; `at` is where in the text an error stopped it. A new call cancels
    // the one before.
    AsyncFunction("speak") { speech: SpeechRecord, promise: Promise ->
      if (speech.engine !in Engines.supported || !packs.isInstalled(speech.pack)) {
        promise.resolve(mapOf("outcome" to "error", "at" to 0))
        return@AsyncFunction
      }
      val ended = AtomicBoolean(false)
      try {
        speaker.value.speak(
          Utterance(
            pack = speech.engine,
            dir = packs.dir(speech.pack),
            voice = speech.voice,
            language = speech.language,
            pieces = speech.pieces.map { piece -> Piece(piece.start, piece.text, piece.words.map { it.toDoubleArray() }) },
            rate = speech.rate.coerceIn(0.5f, 2f),
            pitch = speech.pitch.coerceIn(0.5f, 2f),
            pauseMs = speech.pauseMs.coerceIn(0, 2000),
            onWord = { start, end -> sendEvent("onWord", mapOf("id" to speech.id, "start" to start, "end" to end)) },
            onEnd = { outcome, at ->
              if (ended.compareAndSet(false, true)) promise.resolve(mapOf("outcome" to outcome, "at" to at))
            }
          )
        )
      } catch (e: Exception) {
        if (ended.compareAndSet(false, true)) promise.reject(CodedException("ERR_NATURAL_VOICE", e.message, e))
      }
    }

    Function("stop") { if (speaker.isInitialized()) speaker.value.stop() }

    OnDestroy { if (speaker.isInitialized()) speaker.value.shutdown() }
  }
}
