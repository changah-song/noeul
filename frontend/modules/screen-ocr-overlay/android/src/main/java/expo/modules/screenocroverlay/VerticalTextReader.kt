package expo.modules.screenocroverlay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.os.SystemClock
import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognizer
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val TAG = "ScreenOcrVertical"

// A detected column must be this much taller than it is wide (two characters or more).
private const val MIN_COLUMN_ASPECT = 1.8f
private const val MIN_COLUMN_WIDTH_PX = 10
// A first-pass line this tall for its width, or turned on its side, hints at columns.
private const val HINT_LINE_ASPECT = 1.5f
private const val HINT_ANGLE_TOLERANCE = 30f
// Rotated-pass lines tilted more than this aren't columns.
private const val MAX_COLUMN_LINE_ANGLE = 25f
// Pieces of ink closer than this (in character sizes) can belong to one character.
private const val MAX_CHARACTER_HEIGHT = 1.12f
private const val MAX_INNER_GAP = 0.3f
// Ink runs this tall are pictures or rules, not characters.
private const val MAX_PIECE_HEIGHT = 3f
private const val MIN_TARGET_OVERLAP = 0.3f
// In AUTO, a column found where the first pass read nothing needs this confidence.
private const val AUTO_MIN_CONFIDENCE = 0.3f
// In AUTO, a column replaces level first-pass lines only when it reads this many
// times more characters in the same place. Lines read across a run of columns
// pick up about one character from each.
private const val AUTO_CHARACTER_RATIO = 1.5f
private const val MAX_STRIP_SIDE_PX = 8000
private const val TOP_CHROME_RATIO = 0.14f

data class VerticalColumnRead(
  val rect: Rect,
  val confidence: Float,
  val targets: List<OcrTapTarget>
)

private class VerticalCell(
  val rect: Rect,
  val spaceBefore: Boolean
) {
  val stripRect = Rect()
}

private class VerticalColumn(
  val rect: Rect,
  val pitch: Int,
  val background: Int,
  val cells: List<VerticalCell>
)

private class StripRow(
  val column: VerticalColumn,
  val top: Int,
  val bottom: Int
)

private class Strip(
  val bitmap: Bitmap,
  val rows: List<StripRow>
)

// Reads top-to-bottom text. ML Kit only reads lines that run left to right: given
// a column it reads the characters as if they lay on their side. So the columns
// are found on a turned copy of the screen, each column is cut into characters,
// and the characters are laid out upright in a row that ML Kit can read. Words
// read from that row are mapped back to their place in the column.
class VerticalTextReader(
  private val recognizer: TextRecognizer,
  private val language: String?
) {
  fun hasVerticalHints(text: Text): Boolean =
    text.textBlocks.any { block ->
      block.lines.any { line ->
        line.text.count { it.isLetterOrDigit() } >= 2 && (isSidewaysLine(line) || isCrossColumnLine(line))
      }
    }

  fun read(bitmap: Bitmap, firstPass: Text, filterTopChrome: Boolean): List<VerticalColumnRead> {
    val startMs = SystemClock.elapsedRealtime()
    val columns = findColumns(bitmap, firstPass, filterTopChrome)
    val findMs = SystemClock.elapsedRealtime()
    if (columns.isEmpty()) {
      Log.d(TAG, "no columns (${findMs - startMs} ms)")
      return emptyList()
    }
    val strip = buildStrip(bitmap, columns) ?: return emptyList()
    return try {
      val text = Tasks.await(recognizer.process(InputImage.fromBitmap(strip.bitmap, 0)))
      val reads = mapStripText(text, strip, bitmap.height, filterTopChrome)
      Log.d(
        TAG,
        "columns=${columns.size} read=${reads.size} " +
          "find=${findMs - startMs}ms total=${SystemClock.elapsedRealtime() - startMs}ms"
      )
      reads
    } finally {
      strip.bitmap.recycle()
    }
  }

  // Keeps the columns that read better than whatever the first pass found in the
  // same place, and drops first-pass words inside the kept columns.
  fun merge(
    horizontal: SerializedOcrResult,
    horizontalText: Text,
    columns: List<VerticalColumnRead>,
    direction: OcrTextDirection
  ): SerializedOcrResult {
    val kept = columns.filter { column ->
      if (column.targets.none { it.kind == "word" }) {
        return@filter false
      }
      if (direction == OcrTextDirection.VERTICAL) {
        return@filter true
      }
      val overlapping = horizontalText.textBlocks
        .flatMap { it.lines }
        .filter { line -> line.boundingBox?.let { overlapFraction(it, column.rect) >= MIN_TARGET_OVERLAP } == true }
      val columnCharacters = column.targets
        .filter { it.kind == "line" }
        .sumOf { target -> target.lineText.count { it.isLetterOrDigit() } }
      // A column the first pass found as one sideways line was read lying on its
      // side, and a line read across columns picks one character from each; both
      // are signs of columns, not competing lines.
      val sideways = overlapping.filter { isSidewaysLine(it) || isCrossColumnLine(it) }
      val level = overlapping - sideways.toSet()
      val levelCharacters = level.sumOf { line -> charactersInside(line, column.rect).toDouble() }.toFloat()
      val keep = when {
        overlapping.isEmpty() -> column.confidence >= AUTO_MIN_CONFIDENCE
        level.isEmpty() -> true
        else -> columnCharacters >= 2 && columnCharacters > levelCharacters * AUTO_CHARACTER_RATIO
      }
      keep
    }
    if (kept.isEmpty()) {
      return horizontal
    }
    // A short column at the end of a kept block of columns belongs with them.
    val neighbours = columns.filter { column ->
      column !in kept &&
        column.targets.any { it.kind == "word" } &&
        kept.any { other -> isNeighbourColumn(column.rect, other.rect) }
    }
    val keptRects = (kept + neighbours).map { it.rect }
    // A line read across several columns overlaps each only a little.
    val horizontalTargets = horizontal.targets.filterNot { target ->
      keptRects.sumOf { rect -> overlapFraction(target.box, rect).toDouble() } >= MIN_TARGET_OVERLAP
    }
    return OcrSerializer.withTargets(horizontal, horizontalTargets + (kept + neighbours).flatMap { it.targets })
  }

  private fun findColumns(bitmap: Bitmap, firstPass: Text, filterTopChrome: Boolean): List<VerticalColumn> {
    // Turned a quarter to the left, a column becomes a line running left to right.
    val matrix = Matrix().apply { postRotate(-90f) }
    val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, false)
    val text = try {
      Tasks.await(recognizer.process(InputImage.fromBitmap(rotated, 0)))
    } finally {
      rotated.recycle()
    }

    val width = bitmap.width
    val candidates = mutableListOf<Rect>()
    text.textBlocks.forEach { block ->
      block.lines.forEach lines@{ line ->
        val box = line.boundingBox ?: return@lines
        if (abs(line.angle) > MAX_COLUMN_LINE_ANGLE) {
          return@lines
        }
        // (x, y) on screen sits at (y, width - x) in the turned copy.
        val rect = Rect(width - box.bottom, box.left, width - box.top, box.right)
        if (!rect.intersect(0, 0, bitmap.width, bitmap.height)) {
          return@lines
        }
        if (rect.width() < MIN_COLUMN_WIDTH_PX || rect.height() < rect.width() * MIN_COLUMN_ASPECT) {
          return@lines
        }
        // The toolbar's menu dots stack like a column; the first pass skips this band too.
        if (filterTopChrome && rect.bottom < bitmap.height * TOP_CHROME_RATIO) {
          return@lines
        }
        candidates.add(rect)
      }
    }
    // ML Kit's detector misses columns, Hangul ones most of all, so also look for
    // them between the blank gaps where the first pass shows a block of columns.
    candidates.addAll(
      projectedColumns(bitmap, firstPass).filterNot { rect ->
        filterTopChrome && rect.bottom < bitmap.height * TOP_CHROME_RATIO
      }
    )

    // Right to left, the order columns are read in. Padding can make two pieces of
    // one column overlap; keep the first.
    val columns = mutableListOf<VerticalColumn>()
    candidates
      .sortedWith(compareByDescending<Rect> { it.centerX() }.thenBy { it.top })
      .flatMap { segmentColumn(bitmap, it) }
      .forEach { column ->
        if (columns.none { overlapFraction(column.rect, it.rect) > 0.5f }) {
          columns.add(column)
        }
      }
    return columns
  }

  // Where the first pass read lines across a block of columns (or columns on their
  // side), finds each column between the blank gaps that separate them.
  private fun projectedColumns(bitmap: Bitmap, firstPass: Text): List<Rect> {
    val lines = firstPass.textBlocks.flatMap { it.lines }.filter { it.boundingBox != null }
    val evidence = lines.filter { isSidewaysLine(it) || isCrossColumnLine(it) }
    if (evidence.isEmpty()) {
      return emptyList()
    }
    val sizes = evidence.map { line ->
      val box = line.boundingBox!!
      if (isSidewaysLine(line)) box.width() else box.height()
    }.sorted()
    val characterSize = sizes[sizes.size / 2].coerceAtLeast(MIN_COLUMN_WIDTH_PX)
    // Lines read the ordinary way, like a heading above the columns, bound them.
    val levelLines = (lines - evidence.toSet())
      .filter { line -> line.text.count { it.isLetterOrDigit() } >= 2 }
      .mapNotNull { it.boundingBox }

    // Group nearby evidence into blocks.
    val reach = (characterSize * 1.2f).roundToInt()
    val blocks = mutableListOf<Rect>()
    evidence.mapNotNull { it.boundingBox }.forEach { box ->
      var merged = Rect(box)
      var changed = true
      while (changed) {
        changed = false
        val touching = blocks.firstOrNull { block ->
          Rect.intersects(Rect(block).apply { inset(-reach, -reach) }, merged)
        }
        if (touching != null) {
          blocks.remove(touching)
          merged = Rect(merged).apply { union(touching) }
          changed = true
        }
      }
      blocks.add(merged)
    }

    val candidates = mutableListOf<Rect>()
    blocks.forEach { block ->
      val area = Rect(block).apply { inset(-characterSize / 2, 0) }
      if (!area.intersect(0, 0, bitmap.width, bitmap.height)) {
        return@forEach
      }
      val ink = inkArea(bitmap, area) ?: return@forEach
      val minInk = max(1, (area.height() * 0.003f).toInt())
      val clearGap = max(2, (characterSize * 0.2f).roundToInt())
      val runs = mutableListOf<IntRange>()
      var start = -1
      var lastInk = -1
      for (x in 0 until ink.width) {
        if (ink.colCounts[x] >= minInk) {
          if (start < 0) {
            start = x
          } else if (x - lastInk - 1 >= clearGap) {
            runs.add(start..lastInk)
            start = x
          }
          lastInk = x
        }
      }
      if (start >= 0) {
        runs.add(start..lastInk)
      }

      runs.forEach { run ->
        val runWidth = run.last - run.first + 1
        if (runWidth < characterSize * 0.5f || runWidth > characterSize * 1.6f) {
          return@forEach
        }
        val left = area.left + run.first
        val right = area.left + run.last + 1
        // Reach past the block for column ends the first pass didn't cross, but
        // stop at lines read the ordinary way.
        var top = (block.top - characterSize * 2).coerceAtLeast(0)
        var bottom = (block.bottom + characterSize * 2).coerceAtMost(bitmap.height)
        levelLines.forEach { line ->
          if (line.right <= left || line.left >= right) {
            return@forEach
          }
          if (line.bottom <= block.top + characterSize / 2) {
            top = max(top, line.bottom + 1)
          } else if (line.top >= block.bottom - characterSize / 2) {
            bottom = min(bottom, line.top - 1)
          }
        }
        if (bottom - top >= runWidth * MIN_COLUMN_ASPECT) {
          candidates.add(Rect(left, top, right, bottom))
        }
      }
    }
    Log.d(TAG, "projected: size=$characterSize blocks=${blocks.size} columns=${candidates.size}")
    return candidates
  }

  private class InkArea(
    val width: Int,
    val height: Int,
    val pixels: IntArray,
    val ink: BooleanArray,
    val colCounts: IntArray,
    val background: Int
  )

  // Marks text pixels in an area: those well away from the area's usual brightness.
  private fun inkArea(bitmap: Bitmap, area: Rect): InkArea? {
    val width = area.width()
    val height = area.height()
    if (width <= 2 || height <= 2) {
      return null
    }
    val pixels = IntArray(width * height)
    bitmap.getPixels(pixels, 0, width, area.left, area.top, width, height)
    val luminance = IntArray(pixels.size)
    val histogram = IntArray(256)
    for (index in pixels.indices) {
      val value = pixelLuminance(pixels[index])
      luminance[index] = value
      histogram[value] += 1
    }
    // Text can be a small share of the area, so the darkest few percent decide.
    val low = percentile(histogram, pixels.size, 0.02f)
    val median = percentile(histogram, pixels.size, 0.5f)
    val high = percentile(histogram, pixels.size, 0.98f)
    if (high - low < 28) {
      return null
    }
    val darkText = median >= 128
    val threshold = max(28, ((high - low) * 0.3f).toInt())

    val ink = BooleanArray(pixels.size)
    val colCounts = IntArray(width)
    val backgroundCounts = HashMap<Int, Int>()
    for (y in 0 until height) {
      for (x in 0 until width) {
        val index = y * width + x
        val value = luminance[index]
        val isInk = if (darkText) value < median - threshold else value > median + threshold
        if (isInk) {
          ink[index] = true
          colCounts[x] += 1
        } else {
          val pixel = pixels[index]
          backgroundCounts[pixel] = (backgroundCounts[pixel] ?: 0) + 1
        }
      }
    }
    // The page's own colour (the most common one), so characters pasted onto it
    // don't show the edges of their crops.
    val background = backgroundCounts.maxByOrNull { it.value }?.key ?: return null
    return InkArea(width, height, pixels, ink, colCounts, background)
  }

  // Cuts a column into characters along the gaps between them. A picture or rule
  // inside the column splits it into separate columns.
  private fun segmentColumn(bitmap: Bitmap, detected: Rect): List<VerticalColumn> {
    // Wide: the detected box can sit off the characters. The column's real edges
    // are found below by walking out from its centre to a clear gap.
    val padX = max(2, (detected.width() * 0.45f).roundToInt())
    val padY = max(2, (detected.width() * 0.3f).roundToInt())
    val left = (detected.left - padX).coerceAtLeast(0)
    val right = (detected.right + padX).coerceAtMost(bitmap.width)
    val top = (detected.top - padY).coerceAtLeast(0)
    val bottom = (detected.bottom + padY).coerceAtMost(bitmap.height)
    val width = right - left
    val height = bottom - top
    if (width <= 2 || height <= 2) {
      return emptyList()
    }

    val area = inkArea(bitmap, Rect(left, top, right, bottom)) ?: return emptyList()
    val ink = area.ink
    val colCounts = area.colCounts
    val background = area.background

    // Low, so the ends of wide strokes count toward the column's edges.
    val minColumnInk = max(1, (height * 0.003f).toInt())
    val center = (detected.centerX() - left).coerceIn(0, width - 1)
    val clearGap = max(2, (detected.width() * 0.15f).roundToInt())
    fun edge(step: Int): Int {
      var x = center
      var lastInk = -1
      var blank = 0
      while (x in 0 until width && blank < clearGap) {
        if (colCounts[x] >= minColumnInk) {
          lastInk = x
          blank = 0
        } else {
          blank += 1
        }
        x += step
      }
      return lastInk
    }
    val inkLeft = edge(-1)
    val inkRight = edge(1)
    if (inkLeft < 0 || inkRight <= inkLeft) {
      return emptyList()
    }
    val pitch = inkRight - inkLeft + 1
    if (pitch < MIN_COLUMN_WIDTH_PX) {
      return emptyList()
    }

    val rowCounts = IntArray(height)
    for (y in 0 until height) {
      var count = 0
      for (x in inkLeft..inkRight) {
        if (ink[y * width + x]) {
          count += 1
        }
      }
      rowCounts[y] = count
    }
    val minRowInk = max(1, (pitch * 0.03f).toInt())
    val pieces = mutableListOf<IntRange>()
    var y = 0
    while (y < height) {
      while (y < height && rowCounts[y] < minRowInk) {
        y += 1
      }
      if (y >= height) {
        break
      }
      val start = y
      while (y < height && rowCounts[y] >= minRowInk) {
        y += 1
      }
      pieces.add(start until y)
    }

    // Join pieces that fit inside one character's height.
    val runs = mutableListOf<MutableList<IntRange>>(mutableListOf())
    var currentTop = -1
    var currentBottom = -1
    fun closeCurrent() {
      if (currentTop >= 0) {
        runs.last().add(currentTop..currentBottom)
      }
      currentTop = -1
      currentBottom = -1
    }
    pieces.forEach { piece ->
      if (piece.last - piece.first + 1 > pitch * MAX_PIECE_HEIGHT) {
        closeCurrent()
        if (runs.last().isNotEmpty()) {
          runs.add(mutableListOf())
        }
        return@forEach
      }
      if (currentTop < 0) {
        currentTop = piece.first
        currentBottom = piece.last
        return@forEach
      }
      val gap = piece.first - currentBottom - 1
      val combined = piece.last - currentTop + 1
      if (combined <= pitch * MAX_CHARACTER_HEIGHT && gap <= pitch * MAX_INNER_GAP) {
        currentBottom = piece.last
      } else {
        closeCurrent()
        currentTop = piece.first
        currentBottom = piece.last
      }
    }
    closeCurrent()

    return runs.mapNotNull { cellRanges ->
      if (cellRanges.size < 2) {
        return@mapNotNull null
      }
      val gaps = cellRanges.zipWithNext { above, below -> below.first - above.last - 1 }
      // Characters sit a steady distance apart, centre to centre, however much ink
      // they have; a word space adds to that distance.
      val steps = cellRanges.zipWithNext { above, below -> (below.first + below.last) / 2f - (above.first + above.last) / 2f }
      val typicalStep = steps.sorted()[steps.size / 2]
      val spaceStep = typicalStep + pitch * 0.2f
      // A little room around each character, never reaching into its neighbours.
      val sidePadding = max(1, (pitch * 0.06f).roundToInt())
      val endPadding = max(1, (pitch * 0.05f).roundToInt())
      val cells = cellRanges.mapIndexed { index, range ->
        val above = if (index > 0) gaps[index - 1] / 2 else endPadding
        val below = if (index < gaps.size) gaps[index] / 2 else endPadding
        VerticalCell(
          rect = Rect(
            (left + inkLeft - sidePadding).coerceAtLeast(0),
            (top + range.first - min(endPadding, above)).coerceAtLeast(0),
            (left + inkRight + 1 + sidePadding).coerceAtMost(bitmap.width),
            (top + range.last + 1 + min(endPadding, below)).coerceAtMost(bitmap.height)
          ),
          spaceBefore = index > 0 && steps[index - 1] > spaceStep
        )
      }
      val rect = Rect(cells.first().rect).apply { union(cells.last().rect) }
      VerticalColumn(rect = rect, pitch = pitch, background = background, cells = cells)
    }
  }

  // Lays each column's characters upright in its own row of one picture.
  private fun buildStrip(bitmap: Bitmap, columns: List<VerticalColumn>): Strip? {
    data class RowLayout(val column: VerticalColumn, val width: Int, val height: Int, val padding: Int)

    val layouts = columns.map { column ->
      val padding = max(2, (column.pitch * 0.3f).roundToInt())
      // About the spacing of ordinary lines; wider gaps make ML Kit invent characters.
      val characterGap = max(1, (column.pitch * 0.06f).roundToInt())
      val spaceWidth = max(2, (column.pitch * 0.5f).roundToInt())
      var x = padding
      column.cells.forEach { cell ->
        if (cell.spaceBefore) {
          x += spaceWidth
        }
        cell.stripRect.set(x, 0, x + cell.rect.width(), cell.rect.height())
        x += cell.rect.width() + characterGap
      }
      val rowHeight = column.cells.maxOf { it.rect.height() } + padding * 2
      RowLayout(column, x - characterGap + padding, rowHeight, padding)
    }

    val rowGap = max(4, (columns.maxOf { it.pitch } * 0.5f).roundToInt())
    val stripWidth = layouts.maxOf { it.width }
    var rowTop = rowGap
    val rows = mutableListOf<StripRow>()
    layouts.forEach { layout ->
      if (rowTop + layout.height + rowGap > MAX_STRIP_SIDE_PX) {
        return@forEach
      }
      layout.column.cells.forEach { cell ->
        val cellTop = rowTop + (layout.height - cell.rect.height()) / 2
        cell.stripRect.offsetTo(cell.stripRect.left, cellTop)
      }
      rows.add(StripRow(layout.column, rowTop, rowTop + layout.height))
      rowTop += layout.height + rowGap
    }
    if (rows.isEmpty() || stripWidth > MAX_STRIP_SIDE_PX) {
      return null
    }

    val strip = Bitmap.createBitmap(stripWidth, rowTop, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(strip)
    canvas.drawColor(rows.maxByOrNull { it.column.cells.size }!!.column.background)
    val fill = Paint()
    rows.forEach { row ->
      fill.color = row.column.background
      canvas.drawRect(0f, (row.top - rowGap / 2).toFloat(), stripWidth.toFloat(), (row.bottom + rowGap / 2).toFloat(), fill)
      row.column.cells.forEach { cell ->
        canvas.drawBitmap(bitmap, cell.rect, cell.stripRect, null)
      }
    }
    return Strip(strip, rows)
  }

  // Builds the column's words from the characters ML Kit read in its row. The
  // column was cut into characters here, so their count is known: ML Kit sometimes
  // reads one character twice, and those extras (always low confidence) are
  // dropped. Words break where the column had a wider gap.
  private fun mapStripText(
    text: Text,
    strip: Strip,
    imageHeight: Int,
    filterTopChrome: Boolean
  ): List<VerticalColumnRead> {
    val lines = text.textBlocks.flatMap { it.lines }

    return strip.rows.mapNotNull { row ->
      val rowHeight = row.bottom - row.top
      // Rows all start at the left edge, so their first characters can also be
      // read as a line running down; only lines inside one row count.
      val rowLines = lines.filter { line ->
        val box = line.boundingBox ?: return@filter false
        box.top >= row.top - rowHeight / 4 && box.bottom <= row.bottom + rowHeight / 4
      }
      val symbols = rowLines
        .flatMap { line -> line.elements.flatMap { it.symbols } }
        .filter { symbol -> symbol.boundingBox != null && symbol.text.isNotBlank() }
        .sortedBy { it.boundingBox!!.centerX() }
      val cells = row.column.cells
      if (symbols.isEmpty()) {
        return@mapNotNull null
      }

      val characters = arrayOfNulls<String>(cells.size)
      if (symbols.size >= cells.size) {
        val extras = symbols.withIndex()
          .sortedBy { it.value.confidence }
          .take(symbols.size - cells.size)
          .map { it.index }
          .toSet()
        symbols.filterIndexed { index, _ -> index !in extras }
          .forEachIndexed { index, symbol -> characters[index] = symbol.text }
      } else {
        // Missed characters: place each read one on the cell under it.
        symbols.forEach { symbol ->
          val centerX = symbol.boundingBox!!.centerX()
          val cellIndex = cells.indices.minByOrNull { index ->
            abs(cells[index].stripRect.centerX() - centerX)
          } ?: return@forEach
          if (characters[cellIndex] == null) {
            characters[cellIndex] = symbol.text
          }
        }
      }

      // Words: runs of read cells between the column's wider gaps.
      val words = mutableListOf<Pair<String, Rect>>()
      var wordText = StringBuilder()
      var wordBox: Rect? = null
      fun closeWord() {
        val box = wordBox
        val trimmed = wordText.toString().trim { !it.isLetterOrDigit() }
        if (box != null && trimmed.isNotEmpty()) {
          words.add(trimmed to box)
        }
        wordText = StringBuilder()
        wordBox = null
      }
      // Chinese has no spaces between words, so it only breaks at punctuation.
      val usesSpaces = OcrRecognizers.normalizeLanguage(language) != "zh"
      cells.forEachIndexed { index, cell ->
        val character = characters[index]
        val isPunctuation = character != null && character.none { it.isLetterOrDigit() }
        if ((usesSpaces && cell.spaceBefore) || character == null || isPunctuation) {
          closeWord()
        }
        if (character != null && !isPunctuation) {
          wordText.append(character)
          wordBox = wordBox?.apply { union(cell.rect) } ?: Rect(cell.rect)
        }
      }
      closeWord()

      val lineText = words.joinToString(separator = " ") { it.first }
      if (!OcrSerializer.isTargetLanguageText(lineText, language)) {
        return@mapNotNull null
      }
      val columnBox = Rect(row.column.rect)
      val targets = mutableListOf(
        OcrTapTarget(text = lineText, lineText = lineText, box = columnBox, kind = "line", vertical = true)
      )
      words.forEach { (word, box) ->
        if (filterTopChrome && box.top < imageHeight * TOP_CHROME_RATIO) {
          return@forEach
        }
        targets.add(OcrTapTarget(text = word, lineText = lineText, box = box, kind = "word", vertical = true))
      }
      if (targets.none { it.kind == "word" }) {
        return@mapNotNull null
      }
      VerticalColumnRead(
        rect = columnBox,
        confidence = weightedConfidence(rowLines),
        targets = targets
      )
    }
  }

  private fun percentile(histogram: IntArray, total: Int, fraction: Float): Int {
    val goal = (total * fraction).toInt()
    var seen = 0
    for (value in histogram.indices) {
      seen += histogram[value]
      if (seen > goal) {
        return value
      }
    }
    return histogram.lastIndex
  }

  private fun pixelLuminance(pixel: Int): Int =
    (Color.red(pixel) * 299 + Color.green(pixel) * 587 + Color.blue(pixel) * 114) / 1000
}

// Read across a block of columns, a line picks up one character from each column,
// so its characters sit far apart.
private fun isCrossColumnLine(line: Text.Line): Boolean {
  val boxes = line.elements.flatMap { it.symbols }.mapNotNull { it.boundingBox }.sortedBy { it.left }
  if (boxes.size < 2) {
    return false
  }
  val widths = boxes.map { it.width() }.sorted()
  val typicalWidth = widths[widths.size / 2].coerceAtLeast(1)
  val gaps = boxes.zipWithNext { first, second -> second.left - first.right }.sorted()
  return gaps[gaps.size / 2] >= typicalWidth * 0.45f
}

private fun isSidewaysLine(line: Text.Line): Boolean {
  val box = line.boundingBox ?: return false
  return box.height() >= box.width() * HINT_LINE_ASPECT ||
    abs(abs(line.angle) - 90f) < HINT_ANGLE_TOLERANCE
}

// About how many of a level line's characters fall inside `area`.
private fun charactersInside(line: Text.Line, area: Rect): Float {
  val box = line.boundingBox ?: return 0f
  if (box.width() <= 0) {
    return 0f
  }
  val overlapWidth = (min(box.right, area.right) - max(box.left, area.left)).coerceAtLeast(0)
  return line.text.count { it.isLetterOrDigit() } * overlapWidth.toFloat() / box.width()
}

private fun weightedConfidence(lines: List<Text.Line>): Float {
  var weighted = 0f
  var total = 0
  lines.forEach { line ->
    val length = line.text.count { !it.isWhitespace() }.coerceAtLeast(1)
    weighted += line.confidence * length
    total += length
  }
  return if (total == 0) 0f else weighted / total
}

// Side by side, about a column's width apart, and level with each other.
private fun isNeighbourColumn(column: Rect, other: Rect): Boolean {
  val gap = max(column.left, other.left) - min(column.right, other.right)
  val verticalOverlap = min(column.bottom, other.bottom) - max(column.top, other.top)
  return gap <= max(column.width(), other.width()) * 1.5f &&
    verticalOverlap > 0 &&
    (column.top - other.top).let { abs(it) } <= max(column.width(), other.width()) * 1.5f
}

// How much of `box` lies inside `area`.
private fun overlapFraction(box: Rect, area: Rect): Float {
  val boxArea = box.width().toLong() * box.height()
  if (boxArea <= 0L) {
    return 0f
  }
  val overlap = Rect()
  if (!overlap.setIntersect(box, area)) {
    return 0f
  }
  return (overlap.width().toLong() * overlap.height()).toFloat() / boxArea
}
