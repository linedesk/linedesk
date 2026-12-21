import SwiftUI

@main
struct LinedeskDesignsApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

/// Which design version and screen to show, from the launch arguments (`-variant B -screen call`).
enum Screen: String { case inbox, call, contacts, settings }

enum Launch {
    static var variant: String { UserDefaults.standard.string(forKey: "variant")?.uppercased() ?? "A" }
    static var screen: Screen { Screen(rawValue: UserDefaults.standard.string(forKey: "screen") ?? "") ?? .inbox }
}

struct RootView: View {
    var body: some View {
        Group {
            switch Launch.variant {
            case "B": VariantB(screen: Launch.screen)
            case "C": VariantC(screen: Launch.screen)
            case "D": VariantD(screen: Launch.screen)
            default: VariantA(screen: Launch.screen)
            }
        }
        .tint(Brand.ink)
    }
}
