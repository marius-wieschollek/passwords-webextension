import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, createHmac, generateKeyPairSync, verify} from 'node:crypto';
import {assertion, encode, decode, matches, readKpex} from '../src/js/Helper/Passkey.mjs';
import {isPasskeyEntry} from '../src/js/Helper/CredentialKind.mjs';
import {matchingPasskeys} from '../src/js/Helper/PasskeyOffers.mjs';
import {fillOnly} from '../src/js/Helper/FillOnly.mjs';

const origin = 'https://login.example.org';
const hash = input => createHash('sha256').update(input).digest();
const seed = crypto.getRandomValues(new Uint8Array(32));
const request = {challenge: encode(crypto.getRandomValues(new Uint8Array(32))), ids: ['AQI'], rpId: 'example.org', uv: 'required'};

function fixture(type) {
    const {publicKey, privateKey} = generateKeyPairSync(type, type === 'ec' ? {namedCurve: 'prime256v1'} : {});
    const notes = [
        'KPEX_PASSKEY_RELYING_PARTY: example.org', 'KPEX_PASSKEY_CREDENTIAL_ID: AQI=',
        'KPEX_PASSKEY_USER_HANDLE: Ag', 'KPEX_PASSKEY_FLAG_BE: 1', 'KPEX_PASSKEY_FLAG_BS: 1',
        'KPEX_PASSKEY_PRF: ' + encode(seed),
        'KPEX_PASSKEY_PRIVATE_KEY_PEM: ' + privateKey.export({type: 'pkcs8', format: 'pem'})
    ].join('\n');
    const password = {getNotes: () => notes, getShare: () => null, isShared: () => false, isTrashed: () => false};
    return {publicKey, password, key: readKpex(password)};
}

for(const type of ['ec', 'ed25519']) test('verify ' + type + ' assertion independently', async() => {
    const {key, publicKey} = fixture(type);
    const {response, clientExtensionResults} = await assertion(key, origin, {...request,
        prf: {evalByCredential: {AQI: {first: 'AQ', second: 'Ag'}}}}, true);
    const auth = decode(response.authenticatorData);
    assert.deepEqual(Buffer.from(auth.slice(0, 32)), hash('example.org'));
    assert.equal(auth[32], 29);
    const json = decode(response.clientDataJSON);
    assert.deepEqual(JSON.parse(Buffer.from(json)), {type: 'webauthn.get', challenge: request.challenge, origin, crossOrigin: false});
    assert.ok(verify(type === 'ec' ? 'sha256' : null, Buffer.concat([auth, hash(json)]), publicKey, decode(response.signature)));
    for(const [name, value] of [['first', 1], ['second', 2]]) {
        const salt = hash(Buffer.concat([Buffer.from('WebAuthn PRF\0'), Buffer.from([value])]));
        assert.equal(clientExtensionResults.prf.results[name], createHmac('sha256', seed).update(salt).digest('base64url'));
    }
});

test('reject unsafe RP boundaries, protocols, ports disguised as hosts and private suffixes', () => {
    assert.ok(matches(origin, 'example.org'));
    for(const [url, rp] of [['https://evilexample.org', 'example.org'], ['http://example.org','example.org'],
        [origin,'org'], [origin,'example.org:443'], ['https://a.github.io','github.io'], [origin,'127.0.0.1']]) assert.equal(matches(url, rp), false);
});

test('reject mismatched IDs, short challenges, missing UV and mismatched RP', async() => {
    const {key} = fixture('ec');
    await assert.rejects(assertion(key, origin, request, false));
    for(const change of [{ids: ['AA']}, {challenge: 'AA'}, {rpId: 'login.example.org'}, {prf: {evalByCredential: {AA: {}}}}]) {
        await assert.rejects(assertion(key, origin, {...request, ...change}, true));
    }
    const result = await assertion(key, origin, {...request, uv: 'preferred', ids: []}, false);
    assert.equal(decode(result.response.authenticatorData)[32] & 4, 0);
});

test('skip duplicates, deleted and shared records', () => {
    const {password} = fixture('ec');
    for(const change of [{getShare: () => 'shared'}, {isTrashed: () => true}, {isShared: () => true},
        {getNotes: () => password.getNotes() + '\nKPEX_PASSKEY_RELYING_PARTY: example.org'}]) {
        assert.equal(readKpex({...password, ...change}), null);
    }
});


test('do not paste passkey placeholders, including incomplete imports', async () => {
    const normal = {getLabel: () => 'Login', getNotes: () => ''};
    assert.equal(isPasskeyEntry(normal), false);
    for(const entry of [{...normal, getLabel: () => 'Site (Passkey)'},
        {...normal, getNotes: () => 'KPEX_PASSKEY_CREDENTIAL_ID: AQI'}]) {
        assert.equal(isPasskeyEntry(entry), true);
        assert.equal(await fillOnly(entry), false);
    }
});

test('offer only private visible passkeys for a matching secure origin', () => {
    const entry = {...fixture('ec').password, isHidden: () => false};
    const items = [entry, ...['isHidden', 'isShared', 'isTrashed', 'getShare'].map(k => ({...entry, [k]: () => true}))];
    assert.deepEqual(matchingPasskeys(origin, items), [entry]);
    for(const url of ['http://example.org', 'https://notexample.org', 'https://example.org.evil.test']) {
        assert.deepEqual(matchingPasskeys(url, items), []);
    }
});
