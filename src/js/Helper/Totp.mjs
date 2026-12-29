const labels = /^(?:client\.ios\.otp|otp|totp|totp seed|totp settings|timeotp-(?:secret-base32|period|length|algorithm))$/i;

export function secretField(label) {
    return typeof label === "string" && (labels.test(label.trim()) || /^KPEX_PASSKEY_/i.test(label.trim()));
}

export function publicNotes(notes) {
    let insideKey = false;
    return (notes || '').split(/\r?\n/).filter(line => {
        if(/-----BEGIN PRIVATE KEY-----/.test(line)) insideKey = true;
        const hide = insideKey || /otpauth:\/\//i.test(line) || secretField(line.split(':', 1)[0]);
        if(/-----END PRIVATE KEY-----/.test(line)) insideKey = false;
        return !hide;
    }).join('\n');
}

function base32(value) {
    const text = value.toUpperCase().replace(/\s/g, '');
    const unpadded = text.replace(/=+$/, '');
    if(!/^[A-Z2-7]{16,1024}$/.test(unpadded) || [1, 3, 6].includes(unpadded.length % 8) ||
        (text !== unpadded && text !== unpadded.padEnd(Math.ceil(unpadded.length / 8) * 8, '='))) throw Error();
    let bits = 0, acc = 0;
    const bytes = [];
    for(const c of unpadded) {
        acc = (acc << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
        bits += 5;
        if(bits >= 8) {
            bits -= 8;
            bytes.push(acc >>> bits);
            acc &= (1 << bits) - 1;
        }
    }
    if(acc) throw Error();
    return new Uint8Array(bytes);
}

// Read-only. HOTP would require persisting the counter after every use.
export function parseTotp(notes, fields) {
    try {
        const entries = new Map();
        function add(label, value) {
            label = label.trim().toLowerCase();
            if(!labels.test(label)) return;
            if(entries.has(label)) throw Error();
            entries.set(label, value.trim());
        }
        for(const field of fields) add(field.label, field.value);
        for(const line of (notes || '').split(/\r?\n/)) {
            const sep = line.indexOf(':');
            if(/^\s*otpauth:\/\//i.test(line)) add('otp', line);
            else if(sep > 0) add(line.slice(0, sep), line.slice(sep + 1));
        }
        const keys = ['client.ios.otp', 'otp', 'totp', 'totp seed', 'timeotp-secret-base32'].filter(k => entries.has(k));
        if(keys.length !== 1) return null;
        const raw = entries.get(keys[0]);
        let config;
        if(keys[0] === 'client.ios.otp') {
            config = JSON.parse(raw);
        } else if(/^otpauth:\/\//i.test(raw)) {
            const uri = new URL(raw);
            if(uri.hostname !== 'totp' || uri.username || uri.password || uri.port) return null;
            const params = uri.searchParams;
            if(new Set(params.keys()).size !== [...params].length) return null;
            config = Object.fromEntries(params);
        } else {
            const options = entries.get('totp settings')?.split(';');
            if(options && options.length !== 2) return null;
            config = {secret: raw, period: entries.get('timeotp-period') ?? options?.[0],
                digits: entries.get('timeotp-length') ?? options?.[1], algorithm: entries.get('timeotp-algorithm')};
        }
        const {secret, type = 'totp', algorithm = 'sha1', digits = 6, period = 30} = config;
        const hash = algorithm.toUpperCase().replace(/^HMAC-?/, '').replace(/^SHA-?/, 'SHA-');
        if(type.toLowerCase() !== 'totp' || !['SHA-1', 'SHA-256', 'SHA-512'].includes(hash) ||
            !/^[6-9]$/.test(digits) || !/^[1-9]\d{0,4}$/.test(period) || Number(period) > 86400) return null;
        return {secret: base32(secret), hash, digits: Number(digits), period: Number(period)};
    } catch {
        return null;
    }
}

export async function totp({secret, hash, period, digits}, time = Date.now()) {
    const step = Math.floor(time / (period * 1000));
    const input = new DataView(new ArrayBuffer(8));
    input.setBigUint64(0, BigInt(step));
    const key = await crypto.subtle.importKey('raw', secret, {name: 'HMAC', hash}, false, ['sign']);
    const mac = new DataView(await crypto.subtle.sign('HMAC', key, input));
    const value = mac.getUint32(mac.getUint8(mac.byteLength - 1) & 15) & 0x7fffffff;
    return {code: String(value % 10 ** digits).padStart(digits, '0'), expires: (step + 1) * period * 1000};
}
