// Treat incomplete imports as passkey records too. A placeholder is never a password.
export function isPasskeyEntry(entry) {
    return /^\s*KPEX_PASSKEY_[A-Z_]+\s*:/im.test(entry.getNotes() || '') ||
        /\(passkey\)\s*$/i.test(entry.getLabel());
}
