import AVFoundation
import SwiftUI

/// The call's recording (`GET /v1/calls/<id>/recording`, with the session and workspace like every request): play and
/// pause, where it is, and the speed.
struct RecordingPlayer: View {
    @Environment(Store.self) private var store
    let call: Call
    @State private var player: AVPlayer?
    @State private var playing = false
    @State private var position: Double = 0
    @State private var length: Double = 0
    @State private var rate: Float = 1
    @State private var observer: Any?

    private static let rates: [Float] = [0.75, 1, 1.5, 2]

    var body: some View {
        HStack(spacing: 14) {
            Button {
                toggle()
            } label: {
                Image(systemName: playing ? "pause.fill" : "play.fill")
                    .font(.title3)
                    .frame(width: 36, height: 36)
            }
            .buttonStyle(.glass)
            .buttonBorderShape(.circle)
            .accessibilityLabel(L(playing ? "call.recording.pause" : "call.recording.play"))
            VStack(alignment: .leading, spacing: 6) {
                Waveform(progress: total > 0 ? position / total : 0)
                HStack {
                    Text(Format.duration(Int(position)))
                    Spacer()
                    Text(Format.duration(Int(total)))
                }
                .font(.caption.monospacedDigit())
                .foregroundStyle(.secondary)
            }
            Menu {
                ForEach(Self.rates, id: \.self) { r in
                    Button(L("call.recording.rate", Double(r))) { setRate(r) }
                }
            } label: {
                Text(L("call.recording.rate", Double(rate))).font(.footnote.weight(.semibold)).monospacedDigit()
            }
            .accessibilityLabel(L("call.recording.speed"))
        }
        .onDisappear {
            player?.pause()
            if let observer { player?.removeTimeObserver(observer) }
            observer = nil
        }
    }

    private var total: Double { length > 0 ? length : Double(call.durationSec ?? 0) }

    private func toggle() {
        if player == nil { load() }
        guard let player else { return }
        if playing {
            player.pause()
        } else {
            player.playImmediately(atRate: rate)
        }
        playing.toggle()
    }

    private func setRate(_ r: Float) {
        rate = r
        if playing { player?.rate = r }
    }

    private func load() {
        let api = store.api
        // `through=1`: the server streams it itself, never a redirect to the object store that would carry the session
        // cookie there (security review of #2079, L1).
        let url = api.url("/v1/calls/\(call.id)/recording", query: [URLQueryItem(name: "through", value: "1")])
        var headers = ["Cookie": api.cookieHeader]
        if let workspace = api.workspaceId { headers["x-workspace-id"] = workspace }
        let asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": headers])
        let item = AVPlayerItem(asset: asset)
        let player = AVPlayer(playerItem: item)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
        observer = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.25, preferredTimescale: 600), queue: .main) { time in
            MainActor.assumeIsolated {
                position = time.seconds
                if let d = player.currentItem?.duration.seconds, d.isFinite { length = d }
                if let d = player.currentItem?.duration.seconds, d.isFinite, time.seconds >= d - 0.05 {
                    playing = false
                    player.seek(to: .zero)
                }
            }
        }
        self.player = player
    }
}

/// A drawn waveform (decorative): the played part in ink.
struct Waveform: View {
    var progress: Double
    var height: CGFloat = 30

    var body: some View {
        // Thin bars at the same spacing on every width (a phone, an iPad).
        GeometryReader { geo in
            let bars = max(12, Int(geo.size.width / 5))
            HStack(alignment: .center, spacing: 2) {
                ForEach(0..<bars, id: \.self) { i in
                    Capsule()
                        .fill(Double(i) / Double(bars) < progress ? Brand.ink : Color.secondary.opacity(0.35))
                        .frame(width: 3, height: barHeight(i))
                        .frame(maxWidth: .infinity)
                }
            }
            .frame(height: height)
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }

    private func barHeight(_ i: Int) -> CGFloat {
        let v = abs(sin(Double(i) * 0.71) * cos(Double(i) * 0.23)) * 0.8 + abs(sin(Double(i) * 1.9)) * 0.2
        return 4 + CGFloat(v) * (height - 4)
    }
}
