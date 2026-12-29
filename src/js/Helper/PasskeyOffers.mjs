import {matches, readKpex} from './Passkey.mjs';
import {isPasskeyEntry} from './CredentialKind.mjs';

export function matchingPasskeys(url, entries) {
    if(!url?.startsWith('https://')) return [];
    const {origin} = new URL(url);
    return entries.filter(entry => {
        if(entry.isHidden() || !isPasskeyEntry(entry)) return false;
        const key = readKpex(entry);
        return key && matches(origin, key.rp);
    });
}

// Only the extension UI sees the suggestions. Never send account data to the page.
export function listenForOffers(eligible) {
    if(!chrome.action?.openPopup) return;
    chrome.runtime.onConnect.addListener(port => {
        if(!['offer-passkey', 'pending-passkey'].includes(port.name)) return;
        const sender = port.sender;
        port.disconnect();
        if(sender?.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab?.active ||
            !sender.url?.startsWith('https://') || sender.origin !== new URL(sender.url).origin) return;
        chrome.windows.getLastFocused({populate: true}).then(async win => {
            if(port.name === 'pending-passkey') {
                const name = 'passkey-' + sender.tab.id;
                const session = (await chrome.storage.session.get(name))[name];
                if(!session || session.end <= Date.now() || session.documentId !== sender.documentId ||
                   session.origin !== sender.origin) return;
            }
            const tab = win.tabs.find(t => t.active);
            if(win.focused && tab?.id === sender.tab.id && tab.url === sender.url && eligible(tab)) {
                return chrome.action.openPopup({windowId: win.id});
            }
        }).catch(() => {}); // Toolbar-less windows have no action popup.
    });
}

export function watchLoginFields() {
    if(window !== top || !isSecureContext || location.protocol !== 'https:') return;
    // An untrusted page can only request a UI refresh, never approval.
    let lastRequest = 0;
    window.addEventListener('nextcloud-passkey-request', () => {
        if(!document.hasFocus() || Date.now() - lastRequest < 5000) return;
        lastRequest = Date.now();
        chrome.runtime.connect({name: 'pending-passkey'});
    });
    let offered = false;
    function offer(event) {
        if(offered || !event.isTrusted || !navigator.userActivation.isActive || !document.hasFocus()) return;
        const field = event.target;
        if(!field.matches?.('input[type=password],input[autocomplete~=username],input[autocomplete~=webauthn],input[type=email]')) return;
        if(field.autocomplete.includes('new-password')) return;
        if(!field.autocomplete.includes('webauthn') && !field.matches('input[type=password]') &&
           !(field.form || document).querySelector('input[type=password]')) return;
        offered = true;
        chrome.runtime.connect({name: 'offer-passkey'});
    }
    document.addEventListener('click', offer, true);
    document.addEventListener('keyup', e => { if(e.key === 'Tab') offer(e); }, true);
}
