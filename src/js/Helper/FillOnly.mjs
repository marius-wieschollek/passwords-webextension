import {isPasskeyEntry} from './CredentialKind.mjs';
import {current, requestSite} from './PasskeyTab.mjs';

// Executed in the extension's isolated world, never in the site's JS context.
function fillLogin(origin, username, password) {
    if(window !== top || !isSecureContext || location.origin !== origin || document.visibilityState !== 'visible') return false;
    const visible = field => !field.disabled && !field.readOnly && field.getClientRects().length &&
        field.checkVisibility({checkOpacity: true, checkVisibilityCSS: true});
    const fields = [...document.querySelectorAll('input[type="password" i]')].filter(visible);
    if(fields.length !== 1) return false;
    const [pass] = fields;
    const form = pass.form;
    if(pass.autocomplete.includes('new-password') || (form && new URL(form.action).origin !== origin)) return false;
    const users = [...(form || document).querySelectorAll('input')].filter(field =>
        ['email', 'text', 'tel'].includes(field.type) && visible(field) &&
        (field.type === 'email' || field.autocomplete.includes('username') || /email|login|username/i.test(field.name)));
    if(users.length > 1 || (users[0]?.value && username && users[0].value !== username)) return false;

    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    if(users[0] && username && !users[0].value) set.call(users[0], username);
    set.call(pass, password);
    for(const input of [users[0], pass]) {
        if(!input) continue;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
    }
    return true;
}

export async function fillOnly(entry) {
    if(isPasskeyEntry(entry)) return false;
    const url = new URL(entry.getUrl());
    if(url.protocol !== 'https:' || !entry.getPassword() || entry.isTrashed()) return false;
    let target;
    try {
        target = await current(url.hostname);
    } catch {
        if(!await requestSite(url.hostname, url.origin)) return false;
        target = await current(url.hostname);
    }
    const {origin, tabId, documentId} = target;
    if(origin !== url.origin) return false;
    const [frame] = await chrome.scripting.executeScript({
        target: {tabId, documentIds: [documentId]}, world: 'ISOLATED',
        func: fillLogin, args: [origin, entry.getUserName(), entry.getPassword()]
    });
    return frame?.documentId === documentId && frame.frameId === 0 && frame.result === true;
}
