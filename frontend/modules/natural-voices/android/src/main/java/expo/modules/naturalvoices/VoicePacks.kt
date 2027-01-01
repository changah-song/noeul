package expo.modules.naturalvoices

import java.io.File
import java.security.DigestInputStream
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/**
 * Downloaded voice packs, one folder each. They live outside Android's cloud
 * backup: over its 25 MB limit nothing of the app would be backed up at all.
 */
internal class VoicePacks(private val root: File) {
  fun dir(name: String): File {
    require(NAME.matches(name)) { "Bad voice pack name" }
    return File(root, name)
  }

  fun isInstalled(name: String) = dir(name).isDirectory

  /** Checks [zip] is the file the app expects, unpacks it as [name] and deletes it. */
  fun install(name: String, zip: File, sha256: String) {
    val target = dir(name)
    val partial = File(root, "$name.partial")
    try {
      val digest = MessageDigest.getInstance("SHA-256")
      DigestInputStream(zip.inputStream(), digest).use { input ->
        val buffer = ByteArray(1 shl 16)
        while (input.read(buffer) >= 0) Unit
      }
      val found = digest.digest().joinToString("") { "%02x".format(it) }
      check(found.equals(sha256, ignoreCase = true)) { "The download is damaged" }

      partial.deleteRecursively()
      check(partial.mkdirs()) { "No room for the voices" }
      val inside = partial.canonicalPath + File.separator
      ZipInputStream(zip.inputStream().buffered(1 shl 16)).use { input ->
        while (true) {
          val entry = input.nextEntry ?: break
          val file = File(partial, entry.name)
          check(file.canonicalPath.startsWith(inside)) { "Bad path in the voice pack" }
          if (entry.isDirectory) {
            file.mkdirs()
          } else {
            file.parentFile?.mkdirs()
            file.outputStream().use { input.copyTo(it, 1 shl 16) }
          }
        }
      }
      // Renamed only when whole, so a folder that exists is complete.
      target.deleteRecursively()
      check(partial.renameTo(target)) { "Could not keep the voices" }
    } finally {
      partial.deleteRecursively()
      zip.delete()
    }
  }

  fun remove(name: String) { dir(name).deleteRecursively() }

  private companion object {
    val NAME = Regex("[a-z0-9-]+")
  }
}
