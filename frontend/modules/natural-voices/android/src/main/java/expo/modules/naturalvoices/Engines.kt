package expo.modules.naturalvoices

import android.os.Build
import android.system.Os
import org.json.JSONObject
import java.io.File

/** Takes an engine's sound as it is made. Called by name from C++ (see consumer-rules.pro). */
interface SpeechSink {
  /** False stops the engine. */
  fun audio(samples: FloatArray): Boolean
  /** Word [index] starts [start] seconds into this call's sound. */
  fun word(index: Int, start: Double)
  /** Where each word is in the text, as UTF-8 byte pairs: begin, end, begin, end... A later call replaces an earlier one. */
  fun sources(ranges: IntArray)
}

internal object NeuttsNative {
  init { System.loadLibrary("neutts"); System.loadLibrary("neutts_bridge") }
  external fun open(backbone: ByteArray, decoder: ByteArray, data: ByteArray): Long
  external fun openVoice(model: Long, path: ByteArray, transcript: ByteArray, language: ByteArray): Long
  external fun speak(model: Long, voice: Long, text: ByteArray, language: ByteArray, sink: SpeechSink)
  external fun closeVoice(voice: Long)
  external fun close(model: Long)
}

internal object PhononNative {
  init {
    // Two threads make speech over ten times faster than it plays and leave
    // the rest of the phone alone. Read once, when the library first starts.
    Os.setenv("RAYON_NUM_THREADS", "2", true)
    System.loadLibrary("ptts_ffi")
    System.loadLibrary("phonon_bridge")
  }
  external fun open(dir: ByteArray): Long
  external fun setVoice(handle: Long, name: ByteArray)
  external fun speak(handle: Long, text: ByteArray, sink: SpeechSink)
  external fun close(handle: Long)
}

/** A loaded voice pack. Every call is made on the speaker's one synthesis thread. */
internal interface Engine {
  fun speak(voice: String, language: String, text: String, sink: SpeechSink)
  fun close()
}

/** Korean and Chinese. */
internal class NeuttsEngine(private val dir: File) : Engine {
  private val voices = JSONObject(File(dir, "voices/voices.json").readText())
  private val model = NeuttsNative.open(
    File(dir, "backbone.gguf").path.toByteArray(),
    File(dir, "decoder.gguf").path.toByteArray(),
    File(dir, "data").path.toByteArray()
  )
  private var voice = 0L
  private var voiceName = ""

  override fun speak(voice: String, language: String, text: String, sink: SpeechSink) {
    if (voice != voiceName) {
      val info = voices.getJSONObject(voice)
      dropVoice()
      this.voice = NeuttsNative.openVoice(
        model,
        File(dir, "voices/$voice.mtv").path.toByteArray(),
        info.getString("transcript").toByteArray(),
        info.getString("language").toByteArray()
      )
      voiceName = voice
    }
    NeuttsNative.speak(model, this.voice, text.toByteArray(), language.toByteArray(), sink)
  }

  private fun dropVoice() {
    if (voice != 0L) NeuttsNative.closeVoice(voice)
    voice = 0L
    voiceName = ""
  }

  override fun close() {
    dropVoice()
    NeuttsNative.close(model)
  }
}

/** English. It says nothing about when each word is spoken. */
internal class PhononEngine(dir: File) : Engine {
  private val handle = PhononNative.open(dir.path.toByteArray())
  private var voiceName = ""

  override fun speak(voice: String, language: String, text: String, sink: SpeechSink) {
    if (voice != voiceName) {
      PhononNative.setVoice(handle, voice.toByteArray())
      voiceName = voice
    }
    PhononNative.speak(handle, text.toByteArray(), sink)
  }

  override fun close() = PhononNative.close(handle)
}

internal object Engines {
  /** Which packs this phone's processor can run. */
  val supported: List<String> by lazy {
    // The app may run as 32-bit on a 64-bit phone; its libraries are then 32-bit too.
    if (!android.os.Process.is64Bit() || "arm64-v8a" !in Build.SUPPORTED_ABIS) return@lazy emptyList()
    val features = runCatching {
      File("/proc/cpuinfo").useLines { lines -> lines.firstOrNull { it.startsWith("Features") } }
    }.getOrNull().orEmpty().split(' ', '\t')
    // Phonon is built for the dot-product and half-precision instructions, in
    // phones since about 2019. NeuTTS picks its own code for each processor.
    if ("asimddp" in features && "asimdhp" in features) listOf("neutts", "phonon") else listOf("neutts")
  }

  fun open(pack: String, dir: File): Engine = when (pack) {
    "neutts" -> NeuttsEngine(dir)
    "phonon" -> PhononEngine(dir)
    else -> throw IllegalArgumentException("No voice pack named $pack")
  }
}
