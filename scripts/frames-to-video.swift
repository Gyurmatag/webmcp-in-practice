// Turns screen captures (JPEG frames with timestamps, from packages/bench/src/record) into the talk's MP4s and GIFs.
// macOS only, no installs: AVFoundation writes H.264, ImageIO writes GIF, Core Graphics draws labels.
//
//   swift scripts/frames-to-video.swift <render.json>
//
// A capture folder holds frames.json: { width, height, end, frames: [{ file, t }], clicks: [{ t, x, y, who }],
// events: [{ t, text }] } with t in ms from the start of the capture. render.json says how to lay them out
// (see packages/bench/src/record/render.ts). The layout is drawn on a layoutWidth × layoutHeight canvas and scaled to
// the output size, so a 1440×900 layout comes out at 1920×1200 unchanged, only sharper (the captures are 2×).

import AVFoundation
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct Frame: Decodable { let file: String; let t: Double }
struct Click: Decodable { let t: Double; let x: Double; let y: Double; let who: String? }
struct Event: Decodable { let t: Double; let text: String }
struct Capture: Decodable {
    let width: Int
    let height: Int
    let end: Double
    let frames: [Frame]
    let clicks: [Click]?
    let events: [Event]?
}

struct Pane: Decodable {
    let dir: String
    let label: String?
    let timer: Bool?
    let endAt: Double?      // ms on the capture timeline where the run ended (the timer stops there)
    let doneText: String?   // shown once the run ended
    let toolLog: Bool?      // the latest event under the pane (side by side) or in the band (single)
    let countLabel: String? // e.g. "tool calls": counts events so far
}

struct Config: Decodable {
    let out: String
    let format: String      // "mp4" | "gif"
    let width: Int          // output size
    let height: Int
    let layoutWidth: Int?   // the canvas the layout is drawn on (default: the output size)
    let layoutHeight: Int?
    let bitrate: Int?       // MP4: average bit rate in bit/s (default 8 Mbit/s)
    let poster: String?     // MP4: also write the first frame as a PNG here
    let fps: Double
    let speed: Double?
    let layout: String      // "single" | "side-by-side"
    let title: String?
    let subtitle: String?
    let footer: String?
    let badge: String?
    let band: Bool?         // single: a navy caption band under the (slightly smaller) frame
    let panes: [Pane]
    let leadMs: Double?     // skip this much of the capture
    let tailMs: Double?     // hold the end this long (output time)
    let durationMs: Double? // capture time to render (default: the longest pane end + tail)
}

// MARK: - Colors and text

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: a)
}
let NAVY = rgb(0x0E1126)
let WHITE = rgb(0xFFFFFF)
let MUTED = rgb(0xB9BAC4)
let BLUE = rgb(0x1F36E5)
let GREEN = rgb(0x0EB30B)
let RED = rgb(0xE51F40)

func font(_ size: CGFloat, bold: Bool = false, mono: Bool = false) -> CTFont {
    if mono {
        return CTFontCreateWithName((bold ? "Menlo-Bold" : "Menlo-Regular") as CFString, size, nil)
    }
    let base = CTFontCreateUIFontForLanguage(.system, size, nil)!
    if bold, let b = CTFontCreateCopyWithSymbolicTraits(base, size, nil, .traitBold, .traitBold) { return b }
    return base
}

/// The canvas uses top-left coordinates (we flip the context once).
final class Canvas {
    let ctx: CGContext
    let w: CGFloat
    let h: CGFloat
    init(ctx: CGContext, w: Int, h: Int) {
        self.ctx = ctx
        self.w = CGFloat(w)
        self.h = CGFloat(h)
    }

    func fill(_ r: CGRect, _ c: CGColor, radius: CGFloat = 0) {
        ctx.setFillColor(c)
        if radius > 0 {
            ctx.addPath(CGPath(roundedRect: r, cornerWidth: radius, cornerHeight: radius, transform: nil))
            ctx.fillPath()
        } else {
            ctx.fill(r)
        }
    }

    func stroke(_ r: CGRect, _ c: CGColor, width: CGFloat, radius: CGFloat = 0) {
        ctx.setStrokeColor(c)
        ctx.setLineWidth(width)
        ctx.addPath(CGPath(roundedRect: r, cornerWidth: radius, cornerHeight: radius, transform: nil))
        ctx.strokePath()
    }

    func line(_ s: String, _ f: CTFont, _ c: CGColor) -> CTLine {
        let attrs: [NSAttributedString.Key: Any] = [NSAttributedString.Key(kCTFontAttributeName as String): f, NSAttributedString.Key(kCTForegroundColorAttributeName as String): c]
        return CTLineCreateWithAttributedString(NSAttributedString(string: s, attributes: attrs))
    }

    func textWidth(_ s: String, _ f: CTFont) -> CGFloat {
        CGFloat(CTLineGetTypographicBounds(line(s, f, WHITE), nil, nil, nil))
    }

    /// Draw text with its baseline at y (top-left coordinates). align: 0 left, 1 right, 0.5 center.
    func text(_ s: String, x: CGFloat, y: CGFloat, _ f: CTFont, _ c: CGColor, align: CGFloat = 0, maxWidth: CGFloat? = nil) {
        var str = s
        if let maxWidth {
            while str.count > 4 && textWidth(str, f) > maxWidth { str = String(str.dropLast(2)) + "…" }
            if str != s { str = String(str.dropLast()) + "…" }
        }
        let l = line(str, f, c)
        let width = CGFloat(CTLineGetTypographicBounds(l, nil, nil, nil))
        ctx.saveGState()
        // Undo the flip locally so glyphs are upright.
        ctx.translateBy(x: x - width * align, y: y)
        ctx.scaleBy(x: 1, y: -1)
        ctx.textPosition = .zero
        CTLineDraw(l, ctx)
        ctx.restoreGState()
    }

    func image(_ img: CGImage, in r: CGRect, radius: CGFloat = 0) {
        ctx.saveGState()
        if radius > 0 {
            ctx.addPath(CGPath(roundedRect: r, cornerWidth: radius, cornerHeight: radius, transform: nil))
            ctx.clip()
        }
        // Images draw bottom-up in CG: flip within the rect.
        ctx.translateBy(x: r.minX, y: r.maxY)
        ctx.scaleBy(x: 1, y: -1)
        ctx.interpolationQuality = .high
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: r.width, height: r.height))
        ctx.restoreGState()
    }

    func pill(_ s: String, x: CGFloat, y: CGFloat, _ f: CTFont, fg: CGColor, bg: CGColor, align: CGFloat = 0, padX: CGFloat = 14, height: CGFloat = 34) {
        let tw = textWidth(s, f)
        let w = tw + padX * 2
        let left = x - w * align
        fill(CGRect(x: left, y: y, width: w, height: height), bg, radius: height / 2)
        text(s, x: left + padX, y: y + height / 2 + CTFontGetCapHeight(f) / 2, f, fg)
    }
}

/// Tool calls and their results in a code font, narration in the text font.
func captionFont(_ text: String, _ size: CGFloat) -> CTFont {
    let code = text.hasPrefix("→") || text.range(of: #"^[a-z]+_[a-z_]*($|\(| )"#, options: .regularExpression) != nil
    return code ? font(size - 1, mono: true) : font(size, bold: true)
}

/// One caption line in the band, a little smaller if that makes it fit; a long tool call wraps once, after the
/// argument nearest the middle, so its values stay readable instead of ending in "…".
func drawCaption(_ cv: Canvas, _ s: String, x: CGFloat, center: CGFloat, maxWidth: CGFloat) {
    var size: CGFloat = 20
    while size > 17 && cv.textWidth(s, captionFont(s, size)) > maxWidth { size -= 0.5 }
    let chars = Array(s)
    var cut: Int?
    if cv.textWidth(s, captionFont(s, size)) > maxWidth {
        // ", " followed by the next argument's name ("key: ")
        for i in 0..<max(0, chars.count - 2) where chars[i] == "," && chars[i + 1] == " " {
            var j = i + 2
            while j < chars.count, chars[j].isLetter || chars[j] == "_" { j += 1 }
            guard j > i + 2, j + 1 < chars.count, chars[j] == ":", chars[j + 1] == " " else { continue }
            if cut == nil || abs(i - chars.count / 2) < abs(cut! - chars.count / 2) { cut = i }
        }
    }
    guard let cut else {
        cv.text(s, x: x, y: center + 7, captionFont(s, size), WHITE, maxWidth: maxWidth)
        return
    }
    let f = captionFont(s, 16.5)
    cv.text(String(chars[...cut]), x: x, y: center - 4, f, WHITE, maxWidth: maxWidth)
    cv.text("  " + String(chars[(cut + 2)...]), x: x, y: center + 18, f, WHITE, maxWidth: maxWidth)
}

// MARK: - Captures

final class Source {
    let dir: URL
    let cap: Capture
    private var cacheIndex = -1
    private var cacheImage: CGImage?
    init(dir: String) throws {
        self.dir = URL(fileURLWithPath: dir)
        cap = try JSONDecoder().decode(Capture.self, from: Data(contentsOf: self.dir.appendingPathComponent("frames.json")))
        if cap.frames.isEmpty { throw NSError(domain: "frames", code: 1, userInfo: [NSLocalizedDescriptionKey: "no frames in \(dir)"]) }
    }

    func index(at t: Double) -> Int {
        // frames are sorted by t; binary search for the last frame at or before t
        var lo = 0, hi = cap.frames.count - 1, ans = 0
        while lo <= hi {
            let mid = (lo + hi) / 2
            if cap.frames[mid].t <= t { ans = mid; lo = mid + 1 } else { hi = mid - 1 }
        }
        return ans
    }

    func image(at t: Double) -> CGImage? {
        let i = index(at: t)
        if i == cacheIndex { return cacheImage }
        let url = dir.appendingPathComponent(cap.frames[i].file)
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return cacheImage }
        cacheIndex = i
        cacheImage = img
        return img
    }

    func lastEvent(at t: Double) -> (Int, Event?) {
        let evs = (cap.events ?? []).filter { $0.t <= t }
        return (evs.count, evs.last)
    }

    /// Clicks to draw at t, with their phase: -1…0 while the pointer arrives (the frame still shows the page
    /// before the click), 0…1 while the ring fades out. A ring ends early once the page under it has changed (the
    /// click opened another step or page), so it never sits on content it didn't touch.
    func activeClicks(at t: Double, window: Double) -> [(Click, Double)] {
        (cap.clicks ?? []).compactMap { c in
            let age = t - c.t
            if age >= -ARRIVE && age < 0 { return (c, age / ARRIVE) }
            guard age >= 0 && age <= window, t < ringEnd(c, window: window) else { return nil }
            return (c, age / window)
        }
    }

    private var thumbs: [Int: (w: Int, h: Int, px: [UInt8])] = [:]
    /// A small grey version of frame i (a quarter of a CSS pixel per pixel), for change checks.
    private func thumb(_ i: Int) -> (w: Int, h: Int, px: [UInt8])? {
        if let hit = thumbs[i] { return hit }
        let url = dir.appendingPathComponent(cap.frames[i].file)
        let opts = [kCGImageSourceThumbnailMaxPixelSize: max(cap.width, cap.height) / 4, kCGImageSourceCreateThumbnailFromImageAlways: true] as CFDictionary
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts) else { return nil }
        var px = [UInt8](repeating: 0, count: img.width * img.height)
        let ok = px.withUnsafeMutableBytes { buf -> Bool in
            guard let g = CGContext(data: buf.baseAddress, width: img.width, height: img.height, bitsPerComponent: 8, bytesPerRow: img.width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            g.draw(img, in: CGRect(x: 0, y: 0, width: img.width, height: img.height))
            return true
        }
        guard ok else { return nil }
        thumbs[i] = (img.width, img.height, px)
        return thumbs[i]
    }

    private var ringEnds: [Double: Double] = [:]
    /// When the click's ring stops: at the first captured frame after the click where the page under it, or the
    /// page as a whole, looks different (another page, a dialog closing). Once ended, a ring doesn't come back.
    private func ringEnd(_ c: Click, window: Double) -> Double {
        if let hit = ringEnds[c.t] { return hit }
        var end = c.t + window + 1
        let a = index(at: c.t)
        if let ta = thumb(a) {
            var i = a + 1
            while i < cap.frames.count && cap.frames[i].t <= c.t + window {
                if let tb = thumb(i), tb.w == ta.w, tb.h == ta.h, changed(c, ta, tb) { end = cap.frames[i].t; break }
                i += 1
            }
        }
        ringEnds[c.t] = end
        return end
    }

    /// A third of the 80 × 80 CSS px around the click, or a tenth of the whole frame, differs clearly.
    private func changed(_ c: Click, _ ta: (w: Int, h: Int, px: [UInt8]), _ tb: (w: Int, h: Int, px: [UInt8])) -> Bool {
        let differs = { (i: Int) in abs(Int(ta.px[i]) - Int(tb.px[i])) > 16 }
        var whole = 0
        for i in 0..<ta.px.count where differs(i) { whole += 1 }
        if whole * 10 > ta.px.count { return true }
        let s = Double(ta.w) / Double(cap.width)
        let cx = Int(c.x * s), cy = Int(c.y * s), r = max(4, Int(40 * s))
        var near = 0, total = 0
        for y in max(0, cy - r)...min(ta.h - 1, cy + r) {
            for x in max(0, cx - r)...min(ta.w - 1, cx + r) {
                total += 1 // a bitmap context's first row is the image's top row
                if differs(y * ta.w + x) { near += 1 }
            }
        }
        return total > 0 && near * 3 > total
    }
}

func clock(_ ms: Double) -> String {
    let s = max(0, ms) / 1000
    return String(format: "%d:%04.1f", Int(s) / 60, s.truncatingRemainder(dividingBy: 60))
}

// MARK: - Render

let args = CommandLine.arguments
guard args.count == 2 else {
    FileHandle.standardError.write("usage: swift frames-to-video.swift <render.json>\n".data(using: .utf8)!)
    exit(2)
}
let config = try JSONDecoder().decode(Config.self, from: Data(contentsOf: URL(fileURLWithPath: args[1])))
let sources = try config.panes.map { try Source(dir: $0.dir) }
let W = config.width, H = config.height
let LW = config.layoutWidth ?? W, LH = config.layoutHeight ?? H
let speed = config.speed ?? 1
let lead = config.leadMs ?? 0
let tail = config.tailMs ?? 1500
let captureSpan = config.durationMs ?? (zip(config.panes, sources).map { $0.endAt ?? $1.cap.end }.max()! - lead)
let outputMs = captureSpan / speed + tail
let frameCount = max(1, Int((outputMs / 1000 * config.fps).rounded(.up)))
let CLICK_WINDOW = 650.0 // capture ms a click ring stays visible
let ARRIVE = 450.0       // capture ms the pointer shows before the click lands

func paneTime(_ outMs: Double) -> Double { lead + min(outMs * speed, captureSpan) }

func drawClicks(_ cv: Canvas, _ src: Source, at t: Double, frame r: CGRect) {
    let sx = r.width / CGFloat(src.cap.width), sy = r.height / CGFloat(src.cap.height)
    for (c, p) in src.activeClicks(at: t, window: CLICK_WINDOW) {
        let cx = r.minX + CGFloat(c.x) * sx, cy = r.minY + CGFloat(c.y) * sy
        let radius = (p < 0 ? 10 + 8 * CGFloat(-p) : 10 + 22 * CGFloat(p)) * max(sx, 0.6)
        let alpha = p < 0 ? 0.85 * (1 + CGFloat(p) * 0.5) : 0.85 * (1 - CGFloat(p))
        let color = c.who == "human" ? rgb(0x0E1126, alpha) : rgb(0x1F36E5, alpha)
        cv.ctx.setStrokeColor(rgb(0xFFFFFF, alpha))
        cv.ctx.setLineWidth(5 * max(sx, 0.6))
        cv.ctx.strokeEllipse(in: CGRect(x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2))
        cv.ctx.setStrokeColor(color)
        cv.ctx.setLineWidth(3 * max(sx, 0.6))
        cv.ctx.strokeEllipse(in: CGRect(x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2))
        cv.fill(CGRect(x: cx - 5, y: cy - 5, width: 10, height: 10), color, radius: 5)
    }
}

func renderSingle(_ cv: Canvas, outMs: Double) {
    let pane = config.panes[0], src = sources[0]
    let t = paneTime(outMs)
    cv.fill(CGRect(x: 0, y: 0, width: cv.w, height: cv.h), NAVY)
    let banded = config.band ?? false
    let scale = min(cv.w / CGFloat(src.cap.width), (cv.h - (banded ? 64 : 0)) / CGFloat(src.cap.height))
    let fw = CGFloat(src.cap.width) * scale, fh = CGFloat(src.cap.height) * scale
    // The band takes whatever height the frame leaves (at least 64 px).
    let bandH: CGFloat = banded ? cv.h - fh : 0
    let frame = CGRect(x: (cv.w - fw) / 2, y: 0, width: fw, height: fh)
    if let img = src.image(at: t) { cv.image(img, in: frame) }
    drawClicks(cv, src, at: t, frame: frame)
    let end = pane.endAt ?? src.cap.end
    let elapsed = min(t, end)
    if bandH > 0 {
        let baseline = fh + bandH / 2 + 7
        var right = cv.w - 28
        if pane.timer ?? false {
            let s = clock(elapsed)
            cv.text(s, x: right, y: baseline, font(20, bold: true, mono: true), WHITE, align: 1)
            right -= cv.textWidth(s, font(20, bold: true, mono: true)) + 18
        }
        if let badge = config.badge {
            cv.text(badge, x: right, y: baseline, font(17), MUTED, align: 1)
            right -= cv.textWidth(badge, font(17)) + 24
        }
        if t >= end, let done = pane.doneText {
            // What happens after the run (e.g. the customer's own steps): a second row under the done card
            let after = (pane.toolLog ?? false) ? src.lastEvent(at: t).1.flatMap { $0.t > end ? $0 : nil } : nil
            let shift: CGFloat = after == nil ? 0 : 30
            cv.pill(done, x: 28, y: fh + bandH / 2 - 22 - shift, font(20, bold: true), fg: WHITE, bg: GREEN, padX: 18, height: 44)
            if let ev = after { drawCaption(cv, ev.text, x: 28, center: fh + bandH / 2 + shift + 4, maxWidth: right - 28) }
        } else if pane.toolLog ?? false, let ev = src.lastEvent(at: t).1 {
            drawCaption(cv, ev.text, x: 28, center: fh + bandH / 2, maxWidth: right - 28)
        }
    } else {
        if let badge = config.badge {
            let f = font(18, bold: true)
            let timerText = (pane.timer ?? false) ? "   " + clock(elapsed) : ""
            cv.pill(badge + timerText, x: cv.w - 24, y: 22, f, fg: WHITE, bg: rgb(0x0E1126, 0.88), align: 1, height: 40)
        }
    }
    if bandH == 0, t >= end, let done = pane.doneText {
        cv.pill(done, x: cv.w / 2, y: fh - 70, font(20, bold: true), fg: WHITE, bg: GREEN, align: 0.5, padX: 18, height: 44)
    }
}

func renderSideBySide(_ cv: Canvas, outMs: Double) {
    cv.fill(CGRect(x: 0, y: 0, width: cv.w, height: cv.h), NAVY)
    if let title = config.title { cv.text(title, x: 32, y: 64, font(30, bold: true), WHITE) }
    if let sub = config.subtitle { cv.text(sub, x: 32, y: 100, font(18), MUTED) }
    let margin: CGFloat = 32, gap: CGFloat = 32
    let pw = (cv.w - margin * 2 - gap) / 2
    for (i, (pane, src)) in zip(config.panes, sources).enumerated() {
        let t = paneTime(outMs)
        let ph = pw * CGFloat(src.cap.height) / CGFloat(src.cap.width)
        let x = margin + CGFloat(i) * (pw + gap)
        let y: CGFloat = 214
        let r = CGRect(x: x, y: y, width: pw, height: ph)
        let end = pane.endAt ?? src.cap.end
        let done = t >= end
        if let label = pane.label { cv.text(label, x: x, y: y - 22, font(24, bold: true), WHITE) }
        if pane.timer ?? false {
            cv.text(clock(min(t, end)), x: x + pw, y: y - 22, font(24, bold: true, mono: true), done ? rgb(0x7CE07A) : WHITE, align: 1)
        }
        cv.fill(r.insetBy(dx: -1, dy: -1), rgb(0xFFFFFF, 0.18), radius: 11)
        if let img = src.image(at: t) { cv.image(img, in: r, radius: 10) }
        drawClicks(cv, src, at: t, frame: r)
        let (count, ev) = src.lastEvent(at: t)
        let below = y + ph + 40
        if pane.toolLog ?? false {
            cv.text(ev.map { "→ " + $0.text } ?? "", x: x, y: below, font(17, mono: true), WHITE, maxWidth: pw - 150)
        }
        if let countLabel = pane.countLabel {
            cv.text("\(count) \(countLabel)", x: x + pw, y: below, font(17, bold: true), MUTED, align: 1)
        }
        if done, let doneText = pane.doneText {
            cv.pill(doneText, x: x, y: below + 22, font(18, bold: true), fg: WHITE, bg: rgb(0x0EB30B, 0.9), padX: 16, height: 38)
        }
    }
    if let footer = config.footer {
        let lines = footer.components(separatedBy: "\n")
        for (k, l) in lines.enumerated() {
            cv.text(l, x: 32, y: cv.h - 34 - CGFloat(lines.count - 1 - k) * 24, font(16), MUTED)
        }
    }
}

func render(_ ctx: CGContext, outMs: Double) {
    // Flip to top-left coordinates once.
    ctx.saveGState()
    ctx.translateBy(x: 0, y: CGFloat(H))
    ctx.scaleBy(x: 1, y: -1)
    // Then from the layout canvas to the output size.
    ctx.scaleBy(x: CGFloat(W) / CGFloat(LW), y: CGFloat(H) / CGFloat(LH))
    let cv = Canvas(ctx: ctx, w: LW, h: LH)
    if config.layout == "side-by-side" { renderSideBySide(cv, outMs: outMs) } else { renderSingle(cv, outMs: outMs) }
    ctx.restoreGState()
}

let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
let outURL = URL(fileURLWithPath: config.out)
try? FileManager.default.removeItem(at: outURL)
try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)

func bitmap() -> CGContext {
    CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: srgb, bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
}

if config.format == "mp4" {
    if let poster = config.poster {
        let ctx = bitmap()
        render(ctx, outMs: 0)
        let url = URL(fileURLWithPath: poster)
        guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else { throw NSError(domain: "png", code: 1) }
        CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
        if !CGImageDestinationFinalize(dest) { throw NSError(domain: "png", code: 2) }
        print("\(poster): \(W)×\(H) first frame")
    }
    let writer = try AVAssetWriter(outputURL: outURL, fileType: .mp4)
    // moov before mdat ("faststart"): players and Drive can start before the whole file is loaded.
    writer.shouldOptimizeForNetworkUse = true
    let settings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: W,
        AVVideoHeightKey: H,
        AVVideoColorPropertiesKey: [
            AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
            AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
            AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
        ],
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: config.bitrate ?? 8_000_000,
            AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
            AVVideoMaxKeyFrameIntervalKey: Int(config.fps * 2),
        ],
    ]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: W,
        kCVPixelBufferHeightKey as String: H,
    ])
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? NSError(domain: "mp4", code: 1) }
    writer.startSession(atSourceTime: .zero)
    let timescale = Int32(config.fps * 1000)
    for i in 0..<frameCount {
        while !input.isReadyForMoreMediaData { usleep(2000) }
        var pb: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
        guard let buffer = pb else { throw NSError(domain: "mp4", code: 2) }
        CVPixelBufferLockBaseAddress(buffer, [])
        let ctx = CGContext(
            data: CVPixelBufferGetBaseAddress(buffer), width: W, height: H, bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: srgb,
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
        render(ctx, outMs: Double(i) * 1000 / config.fps)
        CVPixelBufferUnlockBaseAddress(buffer, [])
        adaptor.append(buffer, withPresentationTime: CMTime(value: Int64(i) * 1000, timescale: timescale))
    }
    input.markAsFinished()
    let done = DispatchSemaphore(value: 0)
    writer.finishWriting { done.signal() }
    done.wait()
    if writer.status != .completed { throw writer.error ?? NSError(domain: "mp4", code: 3) }
    // The unoptimized first pass of the faststart rewrite can stay next to the output ("<name>.sb-…"): remove it.
    let dir = outURL.deletingLastPathComponent()
    for name in (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [] where name.hasPrefix(outURL.lastPathComponent + ".sb-") {
        try? FileManager.default.removeItem(at: dir.appendingPathComponent(name))
    }
} else {
    // GIF: render at fps, merge runs of identical frames into one with a longer delay. Written by hand, not with
    // ImageIO: its writer dithers each frame and keeps "unchanged" pixels by colour tolerance, which left faint
    // ghosts of earlier text where the page had moved (mini 2). Here every frame maps to one global palette without
    // dithering (the most frequent colours exactly, the rest by median cut), and a frame stores exactly the pixels
    // whose palette index changed.
    var runs: [(outMs: Double, ms: Double)] = []
    var lastSig = ""
    for i in 0..<frameCount {
        let outMs = Double(i) * 1000 / config.fps
        let t = paneTime(outMs)
        let src = sources[0]
        let clicks = src.activeClicks(at: t, window: CLICK_WINDOW).map { "\($0.0.t):\(Int($0.1 * 8))" }.joined(separator: ",")
        let sig = "\(src.index(at: t))|\(src.lastEvent(at: t).0)|\(clicks)|\(t >= (config.panes[0].endAt ?? src.cap.end))"
        if sig == lastSig, !runs.isEmpty { runs[runs.count - 1].ms += 1000 / config.fps; continue }
        lastSig = sig
        runs.append((outMs, 1000 / config.fps))
    }
    func frame(_ outMs: Double, _ body: (UnsafePointer<UInt8>, Int) -> Void) {
        let ctx = bitmap() // BGRX in memory
        render(ctx, outMs: outMs)
        body(UnsafePointer(ctx.data!.assumingMemoryBound(to: UInt8.self)), ctx.bytesPerRow)
    }
    @inline(__always) func rgbAt(_ p: UnsafePointer<UInt8>, _ o: Int) -> Int { Int(p[o + 2]) << 16 | Int(p[o + 1]) << 8 | Int(p[o]) }

    // Pass 1: how often each exact colour occurs over all frames.
    var hist = [UInt32](repeating: 0, count: 1 << 24)
    for r in runs {
        frame(r.outMs) { p, bpr in
            for y in 0..<H { var o = y * bpr; for _ in 0..<W { hist[rgbAt(p, o)] &+= 1; o += 4 } }
        }
    }
    let palette = gifPalette(hist, size: 255) // index 255 stays free for "unchanged"
    var lut = [UInt16](repeating: 0xFFFF, count: 1 << 24)
    func indexOf(_ c: Int) -> UInt8 {
        let hit = lut[c]
        if hit != 0xFFFF { return UInt8(hit) }
        let r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255
        var best = 0, bestD = Int.max
        for (k, q) in palette.enumerated() {
            let dr = r - (q >> 16) & 255, dg = g - (q >> 8) & 255, db = b - q & 255
            let d = 2 * dr * dr + 4 * dg * dg + 3 * db * db
            if d < bestD { bestD = d; best = k; if d == 0 { break } }
        }
        lut[c] = UInt16(best)
        return UInt8(best)
    }

    // Pass 2: write the file.
    var gif = Data("GIF89a".utf8)
    func u16(_ v: Int) { gif.append(UInt8(v & 255)); gif.append(UInt8((v >> 8) & 255)) }
    u16(W); u16(H)
    gif.append(contentsOf: [0xF7, 0, 0]) // global table of 256 colours, 8-bit
    for k in 0..<256 { let q = k < palette.count ? palette[k] : 0; gif.append(contentsOf: [UInt8((q >> 16) & 255), UInt8((q >> 8) & 255), UInt8(q & 255)]) }
    gif.append(contentsOf: [0x21, 0xFF, 0x0B] + Array("NETSCAPE2.0".utf8) + [0x03, 0x01, 0x00, 0x00, 0x00]) // loop forever
    var prev = [UInt8](repeating: 0, count: W * H)
    var cur = [UInt8](repeating: 0, count: W * H)
    var startMs = 0.0
    for (n, r) in runs.enumerated() {
        frame(r.outMs) { p, bpr in
            for y in 0..<H { var o = y * bpr; let row = y * W; for x in 0..<W { cur[row + x] = indexOf(rgbAt(p, o)); o += 4 } }
        }
        // Delays in centiseconds, rounded on the running total so the clip keeps its length.
        let delay = Int((startMs + r.ms) / 10 + 0.5) - Int(startMs / 10 + 0.5)
        startMs += r.ms
        var x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1
        if n > 0 {
            x0 = W; y0 = H; x1 = -1; y1 = -1
            for y in 0..<H { let row = y * W; for x in 0..<W where cur[row + x] != prev[row + x] { if x < x0 { x0 = x }; if x > x1 { x1 = x }; if y < y0 { y0 = y }; y1 = y } }
            if x1 < 0 { x0 = 0; y0 = 0; x1 = 0; y1 = 0 } // nothing changed: one unchanged pixel carries the delay
        }
        let fw = x1 - x0 + 1, fh = y1 - y0 + 1
        var sub = [UInt8](repeating: 255, count: fw * fh)
        for y in 0..<fh { let row = (y0 + y) * W; for x in 0..<fw { let i = row + x0 + x; if n == 0 || cur[i] != prev[i] { sub[y * fw + x] = cur[i] } } }
        gif.append(contentsOf: [0x21, 0xF9, 0x04, n == 0 ? 0x04 : 0x05]) // keep the frame; transparent index from frame 2 on
        u16(max(delay, 1)); gif.append(contentsOf: [255, 0])
        gif.append(0x2C); u16(x0); u16(y0); u16(fw); u16(fh); gif.append(0)
        gif.append(8)
        let lzw = gifLZW(sub)
        var k = 0
        while k < lzw.count { let len = min(255, lzw.count - k); gif.append(UInt8(len)); gif.append(contentsOf: lzw[k..<(k + len)]); k += len }
        gif.append(0)
        swap(&prev, &cur)
    }
    gif.append(0x3B)
    try gif.write(to: outURL)
}

/// A palette of `size` colours: the apps' key colours and the 48 most frequent exactly (flat surfaces and text),
/// the rest by median cut that favours colourful minorities (blue and green text edges) over large flat areas.
func gifPalette(_ hist: [UInt32], size: Int) -> [Int] {
    // The apps' accent and text colours (CLAUDE.md, globals.css), kept exact even where they cover few pixels.
    // A local, not a global: this script's globals are set up in file order, after the code that calls this.
    let keyColors = [0xFFFAF6, 0xEFEAE6, 0x0E1126, 0xE51F40, 0xBD0B28, 0x1F36E5, 0x0EB30B, 0x0A7F08, 0x5F606D, 0x000000, 0xFFFFFF]
    var colors: [(c: Int, n: Int)] = []
    for c in 0..<hist.count where hist[c] > 0 { colors.append((c, Int(hist[c]))) }
    colors.sort { $0.n > $1.n }
    if colors.count <= size { return colors.map { $0.c } }
    // Each key colour as it was captured: the most frequent colour within a few levels of it.
    var exactSet = Set<Int>()
    for key in keyColors {
        let near = colors.first { abs(($0.c >> 16) - (key >> 16)) <= 4 && abs(($0.c >> 8) & 255 - (key >> 8) & 255) <= 4 && abs($0.c & 255 - key & 255) <= 4 }
        if let near { exactSet.insert(near.c) }
    }
    for x in colors.prefix(48) { exactSet.insert(x.c) }
    let exact = colors.filter { exactSet.contains($0.c) }
    var rest = colors.filter { !exactSet.contains($0.c) }
    func ch(_ c: Int, _ a: Int) -> Int { (c >> (16 - 8 * a)) & 255 }
    // Boxes are ranges of `rest`; split the one with the largest population × longest side.
    var boxes: [Range<Int>] = [0..<rest.count]
    func score(_ b: Range<Int>) -> (Int, Int) {
        guard b.count > 1 else { return (0, 0) }
        var lo = [255, 255, 255], hi = [0, 0, 0], pop = 0
        for i in b { pop += rest[i].n; for a in 0..<3 { let v = ch(rest[i].c, a); lo[a] = min(lo[a], v); hi[a] = max(hi[a], v) } }
        let sides = (0..<3).map { hi[$0] - lo[$0] }
        let axis = sides.firstIndex(of: sides.max()!)!
        return (Int(Double(pop).squareRoot() * 16) * sides[axis], axis)
    }
    while boxes.count < size - exact.count {
        var bestI = -1, best = (0, 0)
        for (i, b) in boxes.enumerated() { let s = score(b); if s.0 > best.0 { best = s; bestI = i } }
        if bestI < 0 { break }
        let b = boxes[bestI]
        rest[b].sort { ch($0.c, best.1) < ch($1.c, best.1) }
        let total = rest[b].reduce(0) { $0 + $1.n }
        var acc = 0, cut = b.lowerBound + 1
        for i in b { acc += rest[i].n; if acc * 2 >= total { cut = max(b.lowerBound + 1, min(i + 1, b.upperBound - 1)); break } }
        boxes[bestI] = b.lowerBound..<cut
        boxes.append(cut..<b.upperBound)
    }
    let means = boxes.map { b -> Int in
        var s = [0, 0, 0], pop = 0
        for i in b { pop += rest[i].n; for a in 0..<3 { s[a] += ch(rest[i].c, a) * rest[i].n } }
        return (0..<3).reduce(0) { $0 << 8 | min(255, (s[$1] + pop / 2) / max(pop, 1)) }
    }
    return exact.map { $0.c } + means
}

/// GIF's variable-length LZW (minimum code size 8), with the code width rules every decoder expects.
func gifLZW(_ data: [UInt8]) -> [UInt8] {
    let clear = 256, eoi = 257
    var codeSize = 9, next = 258
    var table = [Int32](repeating: -1, count: 4096 * 256)
    var used: [Int] = []
    var out: [UInt8] = []
    var buf = 0, bits = 0
    func emit(_ code: Int) {
        buf |= code << bits; bits += codeSize
        while bits >= 8 { out.append(UInt8(buf & 255)); buf >>= 8; bits -= 8 }
    }
    emit(clear)
    var prefix = Int(data[0])
    for i in 1..<data.count {
        let k = Int(data[i]), key = prefix << 8 | k
        let hit = table[key]
        if hit >= 0 { prefix = Int(hit); continue }
        emit(prefix)
        if next < 4096 {
            table[key] = Int32(next); used.append(key); next += 1
            if next > 1 << codeSize && codeSize < 12 { codeSize += 1 }
        } else {
            emit(clear)
            for u in used { table[u] = -1 }
            used.removeAll(keepingCapacity: true)
            codeSize = 9; next = 258
        }
        prefix = k
    }
    emit(prefix)
    if next >= 1 << codeSize && codeSize < 12 { codeSize += 1 }
    emit(eoi)
    if bits > 0 { out.append(UInt8(buf & 255)) }
    return out
}

let attrs = try FileManager.default.attributesOfItem(atPath: outURL.path)
print("\(config.out): \(frameCount) frames, \(String(format: "%.1f", outputMs / 1000)) s, \((attrs[.size] as? Int ?? 0) / 1024) KB")
