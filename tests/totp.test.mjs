import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTotp, publicNotes, secretField, totp} from '../src/js/Helper/Totp.mjs';

// RFC 6238, Appendix B
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
for(const [algorithm, size, expected] of [['SHA1', 20, '94287082'], ['SHA256', 32, '46119246'], ['SHA512', 64, '90693936']]) {
    test(algorithm + ' in native Nextcloud fields', async() => {
        let bits = [...'1234567890'.repeat(7).slice(0, size)].map(c => c.charCodeAt(0).toString(2).padStart(8, '0')).join('');
        const value = JSON.stringify({secret: bits.match(/.{1,5}/g).map(b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(b.padEnd(5, '0'), 2)]).join(''), digits: 8, algorithm});
        assert.deepEqual(await totp(parseTotp('', [{label: 'client.ios.otp', value}]), 59000), {code: expected, expires: 60000});
    });
}

test('KeePassXC URI, KeePass fields, period boundary and zero padding', async() => {
    const uri = 'otpauth://totp/test?digits=8&secret=' + secret;
    const a = parseTotp('otp: ' + uri, []);
    assert.deepEqual(a, parseTotp(uri, []));
    assert.deepEqual(a, parseTotp('TimeOtp-Length: 8\nTimeOtp-Algorithm: HMAC-SHA-1', [{label: 'TimeOtp-Secret-Base32', value: secret}]));
    assert.deepEqual(a, parseTotp('TOTP Seed: ' + secret + '\nTOTP Settings: 30;8', []));
    assert.notEqual((await totp(a, 59999)).code, (await totp(a, 60000)).code);
    assert.equal((await totp(a, 1111111109000)).code, '07081804');
});

test('reject ambiguous, invalid, unsupported and counter-based entries', () => {
    for(const text of ['otp: !','otp: ' + secret + '\ntotp: ' + secret, 'otp: otpauth://hotp/x?secret=' + secret,
        'otp: ' + secret + '\nTimeOtp-Period: 0', 'otp: otpauth://totp/x?digits=7&digits=6&secret=' + secret]) {
        assert.equal(parseTotp(text, []), null);
    }
});

test('read-only view removes seeds and multiline KPEX material', () => {
    assert.equal(publicNotes('safe\notp: xxx\nKPEX_PASSKEY_PRF: xxx\nKPEX_PASSKEY_PRIVATE_KEY_PEM: -----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\nend'), 'safe\nend');
    assert.ok(secretField('client.ios.otp'));
});
