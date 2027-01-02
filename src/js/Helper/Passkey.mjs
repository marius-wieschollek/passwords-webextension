import {getDomain} from 'tldts';

const utf8 = text => new TextEncoder().encode(text);
const join = (...parts) => new Uint8Array(parts.flatMap(part => Array.from(part)));
const digest = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
export const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

function check(test) {
    if(!test) throw new Error('Unsupported passkey request');
}

export function decode(text, max = 1023, min = 1) {
    check(typeof text === 'string' && text.length <= max * 2 + 2 && /^[\w-]*={0,2}$/.test(text));
    const data = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
    check(data.length >= min && data.length <= max && encode(data) === text.replace(/=+$/, ''));
    return data;
}

function flag(value, fallback) {
    if(value === undefined) return fallback;
    check(['1', 'true', '0', 'false'].includes(value));
    return value === '1' || value === 'true';
}

export function readKpex(password) {
    if(password.isTrashed() !== false || password.isShared() !== false || password.getShare()) return null;
    const notes = password.getNotes();
    if(!notes?.includes('KPEX_PASSKEY_PRIVATE_KEY_PEM:')) return null;
    try {
        const fields = new Map();
        for(const [, name, value] of notes.matchAll(/^KPEX_PASSKEY_([A-Z_]+):(.*)$/gm)) {
            check(!fields.has(name));
            fields.set(name, value.trim());
        }
        const pem = /^KPEX_PASSKEY_PRIVATE_KEY_PEM:\s*-----BEGIN PRIVATE KEY-----\s+([A-Za-z0-9+/=\s]+)-----END PRIVATE KEY-----/m.exec(notes);
        check(pem && notes.split('-----BEGIN PRIVATE KEY-----').length === 2);
        const rp = fields.get('RELYING_PARTY');
        check(validRp(rp));
        const be = flag(fields.get('FLAG_BE'), true), bs = flag(fields.get('FLAG_BS'), false);
        check(be || !bs);
        return {
            rp, be, bs,
            id: encode(decode(fields.get('CREDENTIAL_ID'))),
            handle: encode(decode(fields.get('USER_HANDLE'), 64)),
            key: Uint8Array.from(atob(pem[1].replace(/\s/g, '')), c => c.charCodeAt(0)),
            prf: fields.has('PRF') ? decode(fields.get('PRF').replaceAll('+', '-').replaceAll('/', '_'), 32, 32) : null
        };
    } catch { return null; }
}

function validRp(rp) {
    return typeof rp === 'string' && rp.length <= 253 && /^[a-z0-9.-]+$/.test(rp) &&
        rp.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) &&
        new URL('https://' + rp).hostname === rp && !!getDomain(rp, {allowPrivateDomains: true});
}

export function matches(origin, rp) {
    const url = new URL(origin);
    return url.protocol === 'https:' && url.origin === origin && validRp(rp) &&
        (url.hostname === rp || url.hostname.endsWith('.' + rp));
}

// WebCrypto returns r || s, while WebAuthn ES256 signatures are DER sequences.
function der(bytes) {
    function integer(part) {
        while(part.length > 1 && part[0] === 0) part = part.slice(1);
        if(part[0] & 128) part = join([0], part);
        return join([2, part.length], part);
    }
    check(bytes.length === 64);
    const body = join(integer(bytes.slice(0, 32)), integer(bytes.slice(32)));
    return join([48, body.length], body);
}

async function sign(pkcs8, data) {
    let key;
    try {
        key = await crypto.subtle.importKey('pkcs8', pkcs8, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
    } catch {
        key = await crypto.subtle.importKey('pkcs8', pkcs8, 'Ed25519', false, ['sign']);
        return encode(await crypto.subtle.sign('Ed25519', key, data));
    }
    return encode(der(new Uint8Array(await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, data))));
}

async function evaluatePrf(seed, values) {
    const key = await crypto.subtle.importKey('raw', seed, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
    async function evaluate(value) {
        const salt = await digest(join(utf8('WebAuthn PRF\0'), decode(value, 4096, 0)));
        return encode(await crypto.subtle.sign('HMAC', key, salt));
    }
    const results = {first: await evaluate(values.first)};
    if(values.second !== undefined) results.second = await evaluate(values.second);
    return {results};
}

export function validateRequest(credential, origin, request) {
    const {rp, id} = credential;
    check(matches(origin, rp) && request.rpId === rp);
    decode(request.challenge, 4096, 16);
    check(['preferred', 'required', 'discouraged'].includes(request.uv));
    check(Array.isArray(request.ids) && request.ids.length <= 128);
    const ids = request.ids.map(value => encode(decode(value)));
    check(!ids.length || ids.includes(id));
    const byId = request.prf?.evalByCredential;
    if(byId) check(Object.keys(byId).every(key => ids.includes(key)));
    return request.uv === 'required' || !!request.prf;
}

// Call only after explicit approval in extension UI. Origin is obtained in the isolated world.
export async function assertion(credential, origin, request, verified) {
    const needsVerification = validateRequest(credential, origin, request);
    check(!needsVerification || verified === true);
    const flags = 1 | (verified === true ? 4 : 0) | (credential.be ? 8 : 0) | (credential.bs ? 16 : 0);
    const auth = join(await digest(utf8(credential.rp)), [flags, 0, 0, 0, 0]);
    const client = utf8(JSON.stringify({type: 'webauthn.get', challenge: encode(decode(request.challenge, 4096)), origin, crossOrigin: false}));
    const signature = await sign(credential.key, join(auth, await digest(client)));
    const values = request.prf?.evalByCredential?.[credential.id] ?? request.prf?.eval;
    const extensions = {};
    if(values && credential.prf) extensions.prf = await evaluatePrf(credential.prf, values);
    return {id: credential.id, rawId: credential.id, type: 'public-key', authenticatorAttachment: 'platform',
        response: {clientDataJSON: encode(client), authenticatorData: encode(auth), signature, userHandle: credential.handle},
        clientExtensionResults: extensions};
}
