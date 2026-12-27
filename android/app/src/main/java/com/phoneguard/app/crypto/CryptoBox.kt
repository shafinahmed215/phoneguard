package com.phoneguard.app.crypto

import com.goterl.lazysodium.LazySodiumAndroid
import com.goterl.lazysodium.SodiumAndroid
import com.goterl.lazysodium.utils.Key
import java.security.MessageDigest

object CryptoBox {
    private val lazySodium = LazySodiumAndroid(SodiumAndroid())

    /**
     * Computes the SHA-256 digest of plaintext bytes.
     */
    fun computeSha256(data: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val hash = digest.digest(data)
        return hash.joinToString("") { "%02x".format(it) }
    }

    /**
     * Encrypts plaintext bytes using X25519 sealed box (crypto_box_seal)
     * with the laptop's public key hex string.
     */
    fun seal(plainBytes: ByteArray, publicKeyHex: String): ByteArray {
        val pubKey = Key.fromHexString(publicKeyHex)
        val cipherBytes = ByteArray(plainBytes.size + SodiumAndroid.CRYPTO_BOX_SEALBYTES)

        val success = lazySodium.cryptoBoxSeal(
            cipherBytes,
            plainBytes,
            plainBytes.size.toLong(),
            pubKey.asBytes
        )

        if (!success) {
            throw IllegalStateException("Failed to seal bytes with libsodium crypto_box_seal")
        }

        return cipherBytes
    }
}
