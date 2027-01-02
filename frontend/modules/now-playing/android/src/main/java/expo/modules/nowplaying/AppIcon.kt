package expo.modules.nowplaying

import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.util.Base64
import java.io.ByteArrayOutputStream

/** A music app's own icon, as a small picture. */
internal object AppIcon {
  private const val SIZE = 120

  fun read(context: Context, app: String): String? = try {
    val icon = context.packageManager.getApplicationIcon(app)
    val bitmap = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
    icon.setBounds(0, 0, SIZE, SIZE)
    icon.draw(Canvas(bitmap))
    val png = ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    "data:image/png;base64," + Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP)
  } catch (_: PackageManager.NameNotFoundException) {
    null
  }
}
