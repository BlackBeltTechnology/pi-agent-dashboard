// Blind reading test with the built-in macOS text recogniser (runs locally, no language correction).
// Usage: swift blind_read.swift image1.png [image2.png ...]
import AppKit
import Vision

for path in CommandLine.arguments.dropFirst() {
    guard let image = NSImage(contentsOfFile: path),
          let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        print("\(path): unreadable image"); continue
    }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    try? VNImageRequestHandler(cgImage: cg).perform([request])
    let reads = (request.results ?? []).map { r in
        r.topCandidates(3).map { "\($0.string) (\(String(format: "%.2f", $0.confidence)))" }.joined(separator: " | ")
    }
    print("\(path): \(reads.isEmpty ? "no text recognised" : reads.joined(separator: " // "))")
}
