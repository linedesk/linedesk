package ai.linedesk.app.api

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Where the secrets of this phone live between starts of the app: the session cookies, a sign-in in progress. */
interface Vault {
    operator fun get(name: String): String?
    operator fun set(name: String, value: String?)
}

/**
 * Encrypted with an AES-256-GCM key of the Android Keystore that never leaves the phone (hardware-backed where the
 * phone has it); the ciphertext sits in the app's private preferences, which no backup takes (data_extraction_rules).
 * A key that cannot decrypt any more (a restore to another phone) reads as nothing: the person signs in again.
 */
class KeystoreVault(context: Context) : Vault {
    private val prefs = context.getSharedPreferences("linedesk.vault", Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    @Synchronized
    override fun get(name: String): String? {
        unsealed[name]?.let { return it }
        val stored = prefs.getString(name, null) ?: return null
        return runCatching {
            val bytes = Base64.decode(stored, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV_SIZE))
            String(cipher.doFinal(bytes, IV_SIZE, bytes.size - IV_SIZE), Charsets.UTF_8)
        }.getOrNull()
    }

    /** Values the Keystore could not seal: kept for this run of the app only, never written in plain text. */
    private val unsealed = mutableMapOf<String, String>()

    /**
     * A Keystore that refuses (a key made invalid, a broken Keystore on some phones) never crashes the app: the key is
     * made again once; if that fails too, the value lives in memory until the app ends and the person signs in again
     * next time.
     */
    @Synchronized
    override fun set(name: String, value: String?) {
        unsealed.remove(name)
        if (value == null) {
            prefs.edit().remove(name).apply()
            return
        }
        val sealed = runCatching { seal(value) }.recoverCatching {
            runCatching { KeyStore.getInstance(KEYSTORE).apply { load(null) }.deleteEntry(ALIAS) }
            seal(value)
        }.getOrNull()
        if (sealed != null) {
            prefs.edit().putString(name, sealed).apply()
        } else {
            prefs.edit().remove(name).apply()
            unsealed[name] = value
        }
    }

    private fun seal(value: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        return Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "ai.linedesk.app.session"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_SIZE = 12
    }
}

/** Kept in memory only: tests and the demo server. */
class MemoryVault : Vault {
    private val values = mutableMapOf<String, String>()
    override fun get(name: String) = values[name]
    override fun set(name: String, value: String?) {
        if (value == null) values.remove(name) else values[name] = value
    }
}
