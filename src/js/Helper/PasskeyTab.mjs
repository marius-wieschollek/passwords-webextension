import {assertion, decode, encode, matches, validateRequest} from './Passkey.mjs';

// This function runs in the untrusted page. It receives no vault data.
// It only handles one explicit, top-level get() and never changes create().
export function preparePage(rp, token) {
    const credentials = navigator.credentials;
    const slot = Symbol.for('nextcloud.passwords.' + token);
    const original = credentials.get;
    const previous = Object.getOwnPropertyDescriptor(credentials, 'get');
    const deadline = Date.now() + 60000;
    let pending, timer;

    function reset() {
        clearTimeout(timer);
        window.removeEventListener('pagehide', fail);
        pending?.signal?.removeEventListener('abort', fail);
        delete window[slot];
        if(credentials.get === get) {
            if(previous) Object.defineProperty(credentials, 'get', previous);
            else delete credentials.get;
        }
    }

    function fail() {
        reset();
        pending?.reject(new DOMException('Passkey request cancelled', 'NotAllowedError'));
    }

    function encodeBytes(input) {
        const bytes = ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(input);
        if(bytes.length > 4096) throw Error();
        return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    }

    function salts(values) {
        return {first: encodeBytes(values.first), ...(values.second !== undefined ? {second: encodeBytes(values.second)} : {})};
    }

    function get(options) {
        const pk = options?.publicKey;
        if(!pk || pending || (pk.rpId ?? location.hostname) !== rp || options.signal?.aborted ||
            options.mediation === 'conditional' || options.mediation === 'silent' ||
            pk.extensions?.appid || pk.extensions?.payment || Date.now() >= deadline) {
            return original.apply(this, arguments);
        }
        let request;
        try {
            const list = pk.allowCredentials ?? [];
            if(list.length > 128 || list.some(c => c.type !== 'public-key')) throw Error();
            request = {challenge: encodeBytes(pk.challenge), ids: list.map(c => encodeBytes(c.id)),
                rpId: rp, uv: pk.userVerification ?? 'preferred'};
            const prf = pk.extensions?.prf;
            if(prf) {
                request.prf = {};
                if(prf.eval) request.prf.eval = salts(prf.eval);
                if(prf.evalByCredential) request.prf.evalByCredential = Object.fromEntries(
                    Object.entries(prf.evalByCredential).map(([id, value]) => [id, salts(value)])
                );
            }
        } catch { return original.apply(this, arguments); }
        return new Promise((resolve, reject) => {
            pending = {request, resolve, reject, signal: options.signal};
            window.dispatchEvent(new Event('nextcloud-passkey-request'));
            options.signal?.addEventListener('abort', fail, {once: true});
            if(pk.timeout > 0) {
                clearTimeout(timer);
                timer = setTimeout(fail, Math.min(pk.timeout, deadline - Date.now()));
            }
        });
    }

    window[slot] = {
        read: () => pending?.request ?? null,
        cancel: fail,
        complete(json) {
            if(!pending || Date.now() >= deadline) return false;
            reset();
            const buffer = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)).buffer;
            const extensions = structuredClone(json.clientExtensionResults);
            const results = extensions.prf?.results;
            if(results) for(const key of Object.keys(results)) results[key] = buffer(results[key]);
            const response = Object.create(AuthenticatorAssertionResponse.prototype);
            for(const [name, value] of Object.entries(json.response)) Object.defineProperty(response, name, {value: buffer(value)});
            const credential = Object.create(PublicKeyCredential.prototype);
            const props = {id: json.id, type: json.type, rawId: buffer(json.id), response,
                authenticatorAttachment: json.authenticatorAttachment, getClientExtensionResults: () => structuredClone(extensions),
                toJSON: () => structuredClone(json)};
            for(const [name, value] of Object.entries(props)) Object.defineProperty(credential, name, {value});
            pending.resolve(credential);
            return true;
        }
    };
    Object.defineProperty(credentials, 'get', {value: get, configurable: true, writable: true});
    timer = setTimeout(fail, 60000);
    window.addEventListener('pagehide', fail, {once: true});
    return true;
}

export async function activeSite(rp) {
    const [tab] = await chrome.tabs.query({currentWindow: true, active: true});
    if(!tab?.url || !matches(new URL(tab.url).origin, rp) || !tab.url.startsWith('https://')) throw Error();
    return tab;
}

// A programmatically opened action popup does not receive an activeTab grant.
// Only request the exact HTTPS host from a user click after checking the RP.
export async function requestSite(rp, expectedOrigin) {
    const tab = await activeSite(rp);
    const url = new URL(tab.url);
    if(url.origin !== expectedOrigin || !navigator.userActivation.isActive) return false;
    return chrome.permissions.request({origins: ['https://' + url.hostname + '/*']});
}

export async function current(rp) {
    const tab = await activeSite(rp);
    const [frame] = await chrome.scripting.executeScript({
        target: {tabId: tab.id, frameIds: [0]}, world: 'ISOLATED',
        func: () => window === top && isSecureContext && document.visibilityState === 'visible' ? location.origin : null
    });
    if(!frame?.documentId || frame.frameId !== 0 || !frame.result || frame.result !== new URL(tab.url).origin) throw Error();
    return {origin: frame.result, tabId: tab.id, documentId: frame.documentId};
}

async function page(session, func, ...args) {
    const {tabId, documentId} = session;
    const [frame] = await chrome.scripting.executeScript({target: {tabId, documentIds: [documentId]}, world: 'MAIN', func, args});
    if(frame?.documentId !== documentId || frame.frameId !== 0) throw Error();
    return frame.result;
}

function readPage(token) {
    const bridge = window[Symbol.for('nextcloud.passwords.' + token)];
    return bridge ? {request: bridge.read()} : null;
}

function slot(tabId) {
    return 'passkey-' + tabId;
}

export async function inspect(credential) {
    const target = await current(credential.rp);
    const name = slot(target.tabId);
    const session = (await chrome.storage.session.get(name))[name];
    if(!session || session.documentId !== target.documentId || session.origin !== target.origin ||
        session.end <= Date.now() || session.id !== credential.id) return {target};
    const data = await page(target, readPage, session.token);
    if(!data) return {target};
    const verify = data.request && validateRequest(credential, target.origin, data.request);
    return {target, session, request: data.request, verify};
}

export async function prepare(credential, target) {
    const token = crypto.randomUUID();
    const session = {...target, id: credential.id, token, end: Date.now() + 60000};
    if(!await page(target, preparePage, credential.rp, token)) throw Error();
    try {
        await chrome.storage.session.set({[slot(target.tabId)]: session});
    } catch {
        await page(target, key => window[Symbol.for('nextcloud.passwords.' + key)]?.cancel(), token);
        throw Error();
    }
}

export async function cancel({session}) {
    await chrome.storage.session.remove(slot(session.tabId));
    await page(session, token => window[Symbol.for('nextcloud.passwords.' + token)]?.cancel(), session.token);
}

// This local platform credential belongs to the extension origin. Only its
// public identifier is persisted. Never assert UV based on a button click.
export async function enroll() {
    const local = await navigator.credentials.create({publicKey: {
        rp: {name: 'Nextcloud Passwords'}, challenge: crypto.getRandomValues(new Uint8Array(32)),
        user: {id: crypto.getRandomValues(new Uint8Array(32)), name: 'Passwords', displayName: 'Passwords'},
        pubKeyCredParams: [{type: 'public-key', alg: -7}],
        authenticatorSelection: {authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged'}
    }});
    if(local?.authenticatorAttachment !== 'platform') throw Error();
    await chrome.storage.local.set({passkeyVerifier: encode(local.rawId)});
}

async function verifyDevice() {
    const {passkeyVerifier} = await chrome.storage.local.get('passkeyVerifier');
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const local = await navigator.credentials.get({publicKey: {
        challenge, userVerification: 'required', timeout: 45000,
        allowCredentials: [{id: decode(passkeyVerifier), type: 'public-key', transports: ['internal']}]
    }});
    const client = JSON.parse(new TextDecoder().decode(local.response.clientDataJSON));
    const flags = new Uint8Array(local.response.authenticatorData)[32];
    if(client.origin !== location.origin || client.type !== 'webauthn.get' || client.challenge !== encode(challenge) ||
        local.authenticatorAttachment !== 'platform' || encode(local.rawId) !== passkeyVerifier || (flags & 5) !== 5) throw Error();
}

export async function approve(credential, state) {
    if(!navigator.userActivation.isActive || !state.request || !state.session) throw Error();
    if(state.verify) await verifyDevice();
    const fresh = await inspect(credential);
    if(fresh.session?.token !== state.session.token || JSON.stringify(fresh.request) !== JSON.stringify(state.request)) throw Error();
    const name = slot(fresh.target.tabId);
    await chrome.storage.session.remove(name);
    const response = await assertion(credential, fresh.target.origin, fresh.request, !!state.verify);
    if(Date.now() >= fresh.session.end || !await page(fresh.target, (token, json) =>
        window[Symbol.for('nextcloud.passwords.' + token)]?.complete(json), fresh.session.token, response)) throw Error();
}
