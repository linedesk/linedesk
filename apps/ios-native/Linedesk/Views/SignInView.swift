import SwiftUI

/// Sign-in as on the web: the email, then a code sent to it (or the password), or a provider in the system's sign-in
/// browser. No sign-up here: a new business starts on the web (App Store rule 3.1.1: nothing to buy in the app).
struct SignInView: View {
    @Environment(Store.self) private var store
    enum Step { case email, code, password }

    @State private var methods: AuthMethods?
    @State private var step: Step = .email
    @State private var email = ""
    @State private var code = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?
    @State private var choosingServer = false
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(L("signIn.title")).font(.largeTitle.bold())
                        Text(L("signIn.line")).foregroundStyle(.secondary)
                    }
                    .listRowBackground(Color.clear)
                }
                switch step {
                case .email: emailStep
                case .code: codeStep
                case .password: passwordStep
                }
                if step == .email { providers }
                if let error {
                    Section { Text(error).foregroundStyle(Brand.urgent) }
                }
                Section {
                    Button { choosingServer = true } label: {
                        LabeledContent(L("signIn.serverRow")) {
                            HStack(spacing: 6) {
                                Text(onCloud ? L("signIn.cloud") : (store.api.base.host ?? ""))
                                Image(systemName: "chevron.right").font(.footnote.weight(.semibold))
                                    .foregroundStyle(.tertiary)
                            }
                        }
                        .foregroundStyle(.primary)
                    }
                    .accessibilityIdentifier("server")
                } footer: {
                    Text(L("signIn.noAccount"))
                }
            }
            .readableWidth(520)
            .task { await loadMethods() }
            .sheet(isPresented: $choosingServer) {
                ServerSheet(current: store.api.base) { url in use(server: url) }
            }
        }
    }

    /// Whether the app talks to the build's own server (Linedesk Cloud).
    private var onCloud: Bool { store.api.base.host == Server.builtIn.host }

    /// Google, Apple, Microsoft, GitHub and single sign-on, each with its own mark, as on the web sign-in.
    @ViewBuilder private var providers: some View {
        if let sso = methods?.sso, !sso.isEmpty {
            // Providers come back on a universal link, which only the built-in server's address has.
            if onCloud {
                Section {
                    ForEach(sso) { provider in
                        Button {
                            Task { await run { try await store.auth.signIn(provider: provider.id) } }
                        } label: {
                            HStack(spacing: 10) {
                                ProviderMark(id: provider.id)
                                Text(L("signIn.with", provider.label)).font(.body.weight(.medium))
                            }
                            .frame(maxWidth: .infinity, minHeight: 30)
                        }
                        .buttonStyle(.glass)
                        .controlSize(.large)
                        .disabled(busy)
                        .accessibilityIdentifier("provider-\(provider.id)")
                    }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                }
            } else {
                Section {
                } footer: {
                    Text(L("signIn.ssoCloudOnly"))
                }
            }
        }
    }

    @ViewBuilder private var emailStep: some View {
        Section {
            TextField(L("signIn.email"), text: $email)
                .keyboardType(.emailAddress)
                .textContentType(.username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focused)
                .onSubmit { Task { await continueWithEmail() } }
                .accessibilityIdentifier("email")
            Button {
                Task { await continueWithEmail() }
            } label: {
                Text(L("signIn.continue")).frame(maxWidth: .infinity)
            }
            .buttonStyle(.glassProminent)
            .disabled(busy || !email.contains("@"))
            .accessibilityIdentifier("continue")
        }
    }

    @ViewBuilder private var codeStep: some View {
        Section {
            TextField(L("signIn.code"), text: $code)
                .keyboardType(.numberPad)
                .textContentType(.oneTimeCode)
                .focused($focused)
                .accessibilityIdentifier("code")
            Button {
                Task { await run { try await store.auth.signIn(email: email, code: code) } }
            } label: {
                Text(L("signIn.signIn")).frame(maxWidth: .infinity)
            }
            .buttonStyle(.glassProminent)
            .disabled(busy || code.count < 6)
            .accessibilityIdentifier("signIn")
        } header: {
            Text(L("signIn.codeSent", email))
        } footer: {
            HStack {
                Button(L("signIn.otherEmail")) { step = .email; code = "" }
                if methods?.password == true {
                    Spacer()
                    Button(L("signIn.usePassword")) { step = .password }
                }
            }
            .font(.footnote)
        }
    }

    @ViewBuilder private var passwordStep: some View {
        Section {
            SecureField(L("signIn.password"), text: $password)
                .textContentType(.password)
                .focused($focused)
            Button {
                Task { await run { try await store.auth.signIn(email: email, password: password) } }
            } label: {
                Text(L("signIn.signIn")).frame(maxWidth: .infinity)
            }
            .buttonStyle(.glassProminent)
            .disabled(busy || password.isEmpty)
        } header: {
            Text(email)
        } footer: {
            Button(L("signIn.otherEmail")) { step = .email; password = "" }.font(.footnote)
        }
    }

    private func loadMethods() async {
        methods = try? await store.auth.methods()
    }

    private func continueWithEmail() async {
        guard email.contains("@") else { return }
        if methods?.emailCode == false, methods?.password == true {
            step = .password
            return
        }
        await run(signsIn: false) { try await store.auth.sendCode(email: email) }
        if error == nil { step = .code; focused = true }
    }

    /// Switches to another server (or back to Linedesk Cloud) and reads how it signs in.
    private func use(server url: URL) {
        error = nil
        step = .email
        Task {
            // Nothing of the old server's session may go to the new one (security review of #2079, M1).
            if APIClient.origin(of: url) != store.api.origin {
                await Push.shared.forget(api: store.api)
                store.api.forgetSession()
            }
            if url.host == Server.builtIn.host {
                UserDefaults.standard.removeObject(forKey: Server.key)
            } else {
                UserDefaults.standard.set(url.absoluteString, forKey: Server.key)
            }
            store.api.base = url
            methods = nil
            await loadMethods()
        }
    }

    /// Runs a step; a sign-in that worked starts the app.
    private func run(signsIn: Bool = true, _ work: () async throws -> Void) async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await work()
            if signsIn { await store.start() }
        } catch {
            if (error as? APIError)?.code == "cancelled" { return }
            self.error = error.localizedDescription
        }
    }
}

/// Where the app signs in: Linedesk Cloud, or the business's own Linedesk server (self-hosted) at its https address.
struct ServerSheet: View {
    @Environment(\.dismiss) private var dismiss
    let current: URL
    let choose: (URL) -> Void
    @State private var selfHosted = false
    @State private var address = ""
    @State private var error: String?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker(L("signIn.serverRow"), selection: $selfHosted) {
                        Text(L("signIn.cloud")).tag(false)
                        Text(L("signIn.selfHosted")).tag(true)
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                    .accessibilityIdentifier("serverKind")
                } footer: {
                    Text(L("signIn.serverLine"))
                }
                if selfHosted {
                    Section {
                        TextField(L("signIn.server"), text: $address)
                            .keyboardType(.URL)
                            .textContentType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .focused($focused)
                            .onSubmit(save)
                            .accessibilityIdentifier("serverAddress")
                    } header: {
                        Text(L("signIn.serverAddress"))
                    } footer: {
                        if let error { Text(error).foregroundStyle(Brand.urgent) }
                    }
                }
            }
            .navigationTitle(L("signIn.serverRow"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L("common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L("common.done"), action: save)
                        .disabled(selfHosted && address.trimmingCharacters(in: .whitespaces).isEmpty)
                        .accessibilityIdentifier("serverDone")
                }
            }
            .onAppear {
                selfHosted = current.host != Server.builtIn.host
                address = selfHosted ? (current.host ?? "") : ""
            }
            .onChange(of: selfHosted) { _, on in focused = on }
        }
        .presentationDetents([.medium, .large])
    }

    private func save() {
        guard selfHosted else {
            choose(Server.builtIn)
            dismiss()
            return
        }
        guard let url = Server.parse(address) else {
            error = L("signIn.badServer")
            return
        }
        choose(url)
        dismiss()
    }
}

/// A sign-in provider's own mark, as the providers publish them (apps/web/src/ui/brand-logos.tsx): Google's "G" and
/// Microsoft's four squares in colour, Apple and GitHub in the text colour, single sign-on a building.
struct ProviderMark: View {
    let id: String
    var body: some View {
        Group {
            switch id {
            case "google": Image("GoogleMark").resizable()
            case "microsoft": Image("MicrosoftMark").resizable()
            case "github": Image("GitHubMark").resizable().foregroundStyle(.primary)
            case "apple": Image(systemName: "apple.logo").resizable().foregroundStyle(.primary)
            default: Image(systemName: "building.2").resizable().foregroundStyle(.primary)
            }
        }
        .scaledToFit()
        .frame(width: 18, height: 18)
        .accessibilityHidden(true)
    }
}
