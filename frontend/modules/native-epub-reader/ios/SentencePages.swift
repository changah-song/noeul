import UIKit

// How much of the room around a lone sentence goes above it.
private let sentencePageTopShare: CGFloat = 0.4

// Focus mode's "Alone": every sentence on a page of its own, a little above
// the middle. A sentence that runs on into the next paragraph shares its page
// with the one that finishes it, and an illustration gets its own. One too
// tall for a page flows over several. Mirrors EpubPaginator.paginateSentences.
func paginateSentences(_ chapter: ReaderChapter, config: ReaderLayoutConfig) -> [ReaderPage] {
  let pieces = chapter.blocks.flatMap { layoutPieces($0, config: config, bySentence: true) }
  let joinable = { (layout: ReaderBlockLayout) in
    layout.imageFrame == nil && !layout.block.isHeading && !layout.block.isInert
  }
  var pages: [[ReaderPageItem]] = []
  var unit: [ReaderBlockLayout] = []
  var joined = 0
  for (index, piece) in pieces.enumerated() {
    unit.append(piece)
    let next = pieces[safe: index + 1]
    let joins = next.map { next in
      next.block.id != piece.block.id && joinable(piece) && joinable(next) && joined + 2 <= focusMaxJoinedSentences
        && piece.textRange.map { endsMidSentence(piece.text.substring(with: $0)) } == true
    } ?? false
    joined = joins ? joined + 1 : 0
    // A line's translation (the song reader) stays under its line.
    if joins || next?.block.isInert == true { continue }
    pages.append(contentsOf: sentencePages(unit, height: config.contentHeight))
    unit = []
  }
  if pages.isEmpty { pages = [[]] }
  return pages.enumerated().map { index, items in
    ReaderPage(
      spineIndex: chapter.spineIndex, href: chapter.href, path: chapter.path,
      chapterPageIndex: index, chapterPageCount: pages.count, items: items
    )
  }
}

private func sentencePages(_ unit: [ReaderBlockLayout], height pageHeight: CGFloat) -> [[ReaderPageItem]] {
  var placed: [ReaderPageItem] = []
  var y: CGFloat = 0
  for (index, layout) in unit.enumerated() {
    if index > 0 { y += unit[index - 1].marginBottom + layout.marginTop }
    placed.append(ReaderPageItem(layout: layout, lineRange: 0..<layout.lines.count, y: y, height: layout.contentHeight))
    y += layout.contentHeight
  }
  if y <= pageHeight {
    let above = ((pageHeight - y) * sentencePageTopShare).rounded()
    return [placed.map { ReaderPageItem(layout: $0.layout, lineRange: $0.lineRange, y: $0.y + above, height: $0.height) }]
  }

  var pages: [[ReaderPageItem]] = []
  for layout in unit {
    guard !layout.lines.isEmpty else {
      pages.append([ReaderPageItem(layout: layout, lineRange: 0..<0, y: 0, height: layout.contentHeight)])
      continue
    }
    var start = 0
    while start < layout.lines.count {
      var end = start + 1
      while end < layout.lines.count && layout.height(of: start..<(end + 1)) <= pageHeight { end += 1 }
      pages.append([ReaderPageItem(layout: layout, lineRange: start..<end, y: 0, height: layout.height(of: start..<end))])
      start = end
    }
  }
  return pages
}
