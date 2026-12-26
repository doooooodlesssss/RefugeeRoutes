// Turns the recorded frames, captions and voice into one MP4, and draws the picture the README links from.
import AVFoundation
import AppKit

struct Frame: Decodable { let file: String; let t: Double }
struct Caption: Decodable { let text: String; let note: String; let start: Double; let end: Double }
struct Edit: Decodable { let frames: [Frame]; let captions: [Caption]; let length: Double }

let args = CommandLine.arguments, work = URL(fileURLWithPath: args[1]), out = URL(fileURLWithPath: args[2]), poster = URL(fileURLWithPath: args[3])
let edit = try JSONDecoder().decode(Edit.self, from: Data(contentsOf: work.appendingPathComponent("edit.json")))
let width = 1920, height = 1080, band = 120, fps = 30
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let ink = NSColor(srgbRed: 0.07, green: 0.09, blue: 0.12, alpha: 1)

func write(_ text: String, size: CGFloat, weight: NSFont.Weight, color: NSColor, in box: CGRect, _ context: CGContext) {
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
  let style = NSMutableParagraphStyle(); style.alignment = .center
  let string = NSAttributedString(string: text, attributes: [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color, .paragraphStyle: style])
  let needed = string.size().height
  string.draw(in: CGRect(x: box.minX, y: box.midY - needed / 2, width: box.width, height: needed))
  NSGraphicsContext.restoreGraphicsState()
}
func image(_ path: String) -> CGImage {
  let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil)!
  return CGImageSourceCreateImageAtIndex(source, 0, nil)!
}
func draw(_ picture: CGImage, at t: Double, _ context: CGContext) {
  context.setFillColor(ink.cgColor); context.fill(CGRect(x: 0, y: 0, width: width, height: height))
  context.draw(picture, in: CGRect(x: 0, y: band, width: width, height: height - band))
  guard let caption = edit.captions.last(where: { $0.start <= t }) else { return }
  write(caption.text, size: 40, weight: .medium, color: .white, in: CGRect(x: 60, y: 0, width: width - 120, height: band), context)
  if !caption.note.isEmpty {
    let tag = CGRect(x: width - 560, y: band + 24, width: 530, height: 60)
    context.setFillColor(ink.cgColor); context.addPath(CGPath(roundedRect: tag, cornerWidth: 8, cornerHeight: 8, transform: nil)); context.fillPath()
    write(caption.note, size: 30, weight: .semibold, color: .white, in: tag, context)
  }
}

let silent = work.appendingPathComponent("silent.mp4")
for old in [silent, out] where FileManager.default.fileExists(atPath: old.path) { try FileManager.default.removeItem(at: old) }
let writer = try AVAssetWriter(outputURL: silent, fileType: .mp4)
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 1_000_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoMaxKeyFrameIntervalKey: 90]])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height])
writer.add(input); writer.startWriting(); writer.startSession(atSourceTime: .zero)

var shown = -1, picture = image(edit.frames[0].file)
for n in 0..<Int(edit.length * Double(fps)) {
  try autoreleasepool {
    let t = Double(n) / Double(fps)
    var next = max(shown, 0)
    while next + 1 < edit.frames.count && edit.frames[next + 1].t <= t { next += 1 }
    if next != shown { picture = image(edit.frames[next].file); shown = next }
    while !input.isReadyForMoreMediaData { usleep(2000) }
    var buffer: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &buffer)
    CVPixelBufferLockBaseAddress(buffer!, [])
    let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer!), width: width, height: height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer!), space: space, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    draw(picture, at: t, context)
    CVPixelBufferUnlockBaseAddress(buffer!, [])
    if !adaptor.append(buffer!, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: CMTimeScale(fps))) { throw writer.error! }
  }
}
input.markAsFinished()
await writer.finishWriting()

// The voice, made smaller, then joined to the picture without encoding it again.
let voice = work.appendingPathComponent("voice.m4a"), convert = Process()
convert.executableURL = URL(fileURLWithPath: "/usr/bin/afconvert")
convert.arguments = ["-f", "m4af", "-d", "aac", "-b", "96000", work.appendingPathComponent("voice.wav").path, voice.path]
try convert.run(); convert.waitUntilExit()
let movie = AVMutableComposition()
for (file, type) in [(silent, AVMediaType.video), (voice, AVMediaType.audio)] {
  let asset = AVURLAsset(url: file), track = try await asset.loadTracks(withMediaType: type)[0]
  try movie.addMutableTrack(withMediaType: type, preferredTrackID: kCMPersistentTrackID_Invalid)!.insertTimeRange(try await track.load(.timeRange), of: track, at: .zero)
}
let export = AVAssetExportSession(asset: movie, presetName: AVAssetExportPresetPassthrough)!
export.shouldOptimizeForNetworkUse = true
try await export.export(to: out, as: .mp4)

// The README picture: the map with the missing groups on, and a play button.
let still = image(edit.frames.last!.file), small = CGContext(data: nil, width: 1280, height: 640, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
small.interpolationQuality = .high
small.draw(still, in: CGRect(x: 0, y: 0, width: 1280, height: 640))
small.setFillColor(ink.withAlphaComponent(0.88).cgColor); small.fillEllipse(in: CGRect(x: 580, y: 260, width: 120, height: 120))
small.setFillColor(NSColor.white.cgColor); small.move(to: CGPoint(x: 624, y: 290)); small.addLine(to: CGPoint(x: 624, y: 350)); small.addLine(to: CGPoint(x: 674, y: 320)); small.closePath(); small.fillPath()
let saved = CGImageDestinationCreateWithURL(poster as CFURL, "public.jpeg" as CFString, 1, nil)!
CGImageDestinationAddImage(saved, small.makeImage()!, [kCGImageDestinationLossyCompressionQuality: 0.82] as CFDictionary)
CGImageDestinationFinalize(saved)
