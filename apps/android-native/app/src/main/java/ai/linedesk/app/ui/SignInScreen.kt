package ai.linedesk.app.ui

import ai.linedesk.app.R
import ai.linedesk.app.api.ApiError
import ai.linedesk.app.api.AuthMethods
import ai.linedesk.app.store.Store
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

private enum class Step { Email, Code, Password }

/**
 * Sign-in as on the web: the email, then a code sent to it (or the password), or a provider in the system browser.
 * No sign-up here: a new business starts on the web (nothing to buy in the app).
 */
@Composable
fun SignInScreen(store: Store, error: ApiError?, onUseServer: (String) -> Unit) {
    val platform = LocalPlatform.current
    val scope = rememberCoroutineScope()
    var methods by remember { mutableStateOf<AuthMethods?>(null) }
    var step by remember { mutableStateOf(Step.Email) }
    var email by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<ApiError?>(null) }
    var badServer by remember { mutableStateOf(false) }
    var editingServer by remember { mutableStateOf(false) }
    var server by remember { mutableStateOf(store.api.origin) }
    var serverVersion by remember { mutableStateOf(0) }

    LaunchedEffect(serverVersion) { methods = runCatching { store.auth.methods() }.getOrNull() }
    LaunchedEffect(error) { if (error != null) failed = error }

    fun run(signsIn: Boolean = true, work: suspend () -> Unit, after: () -> Unit = {}) {
        busy = true
        failed = null
        scope.launch {
            try {
                work()
                after()
                if (signsIn) store.start()
            } catch (e: ApiError) {
                if ((e as? ApiError.Refused)?.code != "cancelled") failed = e
            } finally {
                busy = false
            }
        }
    }

    fun continueWithEmail() {
        if (!email.contains("@")) return
        if (methods?.emailCode == false && methods?.password == true) {
            step = Step.Password
            return
        }
        run(signsIn = false, work = { store.auth.sendCode(email.trim()) }, after = { step = Step.Code })
    }

    Surface(Modifier.fillMaxSize(), color = pageColor()) {
        Column(
            Modifier.safeDrawingPadding().imePadding().verticalScroll(rememberScrollState()).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.widthIn(max = 480.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Spacer(Modifier.height(48.dp))
                Text(stringResource(R.string.sign_in_title), style = MaterialTheme.typography.displaySmall)
                Text(stringResource(R.string.sign_in_line), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(12.dp))
                when (step) {
                    Step.Email -> {
                        OutlinedTextField(
                            email, { email = it },
                            Modifier.fillMaxWidth().testTag("email"),
                            label = { Text(stringResource(R.string.sign_in_email)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Go),
                            keyboardActions = KeyboardActions(onGo = { continueWithEmail() }),
                        )
                        Button(::continueWithEmail, Modifier.fillMaxWidth().testTag("continue"), enabled = !busy && email.contains("@")) {
                            Text(stringResource(R.string.sign_in_continue))
                        }
                        if (store.auth.providersWork) {
                            methods?.sso.orEmpty().forEach { provider ->
                                OutlinedButton(
                                    { runCatching { store.auth.providerStart(provider.id) }.onSuccess { platform.startProviderSignIn(it.toString()) } },
                                    Modifier.fillMaxWidth(),
                                    enabled = !busy,
                                ) { Text(stringResource(R.string.sign_in_with, provider.label)) }
                            }
                        }
                    }
                    Step.Code -> {
                        Text(stringResource(R.string.sign_in_code_sent, email), style = MaterialTheme.typography.bodyMedium)
                        OutlinedTextField(
                            code, { code = it.filter(Char::isDigit).take(6) },
                            Modifier.fillMaxWidth().testTag("code"),
                            label = { Text(stringResource(R.string.sign_in_code)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        )
                        Button({ run(work = { store.auth.signInWithCode(email.trim(), code) }) }, Modifier.fillMaxWidth().testTag("signIn"), enabled = !busy && code.length == 6) {
                            Text(stringResource(R.string.sign_in_sign_in))
                        }
                        Row {
                            TextButton({ step = Step.Email; code = "" }) { Text(stringResource(R.string.sign_in_other_email)) }
                            if (methods?.password == true) TextButton({ step = Step.Password }) { Text(stringResource(R.string.sign_in_use_password)) }
                        }
                    }
                    Step.Password -> {
                        Text(email, style = MaterialTheme.typography.bodyMedium)
                        OutlinedTextField(
                            password, { password = it },
                            Modifier.fillMaxWidth(),
                            label = { Text(stringResource(R.string.sign_in_password)) },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                        )
                        Button({ run(work = { store.auth.signInWithPassword(email.trim(), password) }) }, Modifier.fillMaxWidth(), enabled = !busy && password.isNotEmpty()) {
                            Text(stringResource(R.string.sign_in_sign_in))
                        }
                        TextButton({ step = Step.Email; password = "" }) { Text(stringResource(R.string.sign_in_other_email)) }
                    }
                }
                failed?.let { Text(errorWords(it), color = LocalSignal.current.urgent) }
                if (badServer) Text(stringResource(R.string.sign_in_bad_server), color = LocalSignal.current.urgent)
                Spacer(Modifier.height(24.dp))
                if (editingServer) {
                    OutlinedTextField(
                        server, { server = it },
                        Modifier.fillMaxWidth(),
                        placeholder = { Text(stringResource(R.string.sign_in_server)) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    )
                    TextButton({
                        val url = normalizeServer(server)
                        badServer = url == null
                        if (url != null) {
                            onUseServer(url)
                            editingServer = false
                            serverVersion++
                        }
                    }) { Text(stringResource(R.string.sign_in_use_server)) }
                } else {
                    TextButton({ editingServer = true }) { Text(stringResource(R.string.sign_in_other_server)) }
                }
                Text(stringResource(R.string.sign_in_no_account), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** An https address with a host, else null. */
fun normalizeServer(text: String): String? {
    var s = text.trim().trimEnd('/')
    if (!s.contains("://")) s = "https://$s"
    val uri = runCatching { java.net.URI(s) }.getOrNull() ?: return null
    if (uri.scheme != "https" || uri.host.isNullOrBlank()) return null
    return "https://${uri.host}${if (uri.port != -1) ":${uri.port}" else ""}"
}
