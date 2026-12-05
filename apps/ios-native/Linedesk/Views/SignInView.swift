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
    @State private var server = Server.current.absoluteString
    @State private var editingServer = false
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
                // Providers come back on a universal link, which only the built-in server's address has.
                if step == .email, let sso = methods?.sso, !sso.isEmpty, store.api.base.host == Server.builtIn.host {
                    Section {
                        ForEach(sso) { provider in
                            Button {
                                Task { await run { try await store.auth.signIn(provider: provider.id) } }
                            } label: {
                                Label(L("signIn.with", provider.label), systemImage: "person.badge.key")
                            }
                            .disabled(busy)
                        }
                    }
                }
                if let error {
                    Section { Text(error).foregroundStyle(Brand.urgent) }
                }
                Section {
                    if editingServer {
                        TextField(L("signIn.server"), text: $server)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .onSubmit(useServer)
                    } else {
                        Button(L("signIn.otherServer")) { editingServer = true }
                            .font(.footnote)
                    }
                } footer: {
                    Text(L("signIn.noAccount"))
                }
            }
            .task { await loadMethods() }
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

    private func useServer() {
        var text = server.trimmingCharacters(in: .whitespaces)
        if !text.contains("://") { text = "https://" + text }
        guard let url = URL(string: text), url.scheme == "https", url.host != nil else {
            error = L("signIn.badServer")
            return
        }
        editingServer = false
        error = nil
        Task {
            // Nothing of the old server's session may go to the new one (security review of #2079, M1).
            if APIClient.origin(of: url) != store.api.origin {
                await Push.shared.forget(api: store.api)
                store.api.forgetSession()
            }
            UserDefaults.standard.set(url.absoluteString, forKey: Server.key)
            store.api.base = url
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
