<template>
    <section v-if="site" class="passkey">
        <strong>Passkey · {{ site }}</strong>
        <div v-if="password.getUserName()">{{ password.getUserName() }}</div>
        <div v-if="origin" dir="ltr">{{ origin }}</div>
        <p v-if="message" role="status">{{ text(message) }}</p>
        <button v-if="action" type="button" :disabled="busy" @click="run(action)">{{ text(action) }}</button>
        <button v-if="waiting" type="button" :disabled="busy" @click="run('Cancel')">{{ text('Cancel') }}</button>
    </section>
</template>

<script>
    import {isPasskeyEntry} from '@js/Helper/CredentialKind.mjs';
    import {readKpex} from '@js/Helper/Passkey.mjs';
    import {activeSite, requestSite, approve, cancel, enroll, inspect, prepare} from '@js/Helper/PasskeyTab.mjs';
    import LocalisationService from '@js/Services/LocalisationService';

    export default {
        props: ['password'],
        data() {
            return {site: '', origin: '', message: '', action: '', busy: false, waiting: false};
        },
        mounted() {
            if(process.env.APP_PLATFORM === 'chrome' && globalThis.chrome?.scripting && chrome.storage.session) this.refresh();
        },
        beforeDestroy() {
            clearTimeout(this.timer);
        },
        methods: {
            text(key) {
                return LocalisationService.translate('Kpex' + key);
            },
            async refresh() {
                const key = readKpex(this.password);
                if(!key) {
                    if(isPasskeyEntry(this.password)) {
                        this.site = this.password.getLabel();
                        this.message = 'Unavailable';
                    }
                    return;
                }
                this.site = key.rp;
                try {
                    const state = await inspect(key);
                    this.pending = state;
                    this.origin = state.target.origin;
                    this.waiting = !!state.session;
                    if(state.request) {
                        const setup = state.verify && !(await chrome.storage.local.get('passkeyVerifier')).passkeyVerifier;
                        this.message = setup ? 'Local' : 'Confirm';
                        this.action = setup ? 'Enroll' : 'Approve';
                    } else {
                        this.action = state.session ? '' : 'Prepare';
                        this.message = state.session ? 'Waiting' : 'Help';
                    }
                    clearTimeout(this.timer);
                    if(state.session) this.timer = setTimeout(() => this.refresh(), Math.max(50, state.session.end - Date.now()));
                } catch {
                    this.action = '';
                    this.message = 'Unavailable';
                    const tab = await activeSite(key.rp).catch(() => null);
                    if(tab) {
                        this.origin = new URL(tab.url).origin;
                        const origins = ['https://' + new URL(tab.url).hostname + '/*'];
                        if(!await chrome.permissions.contains({origins})) {
                            this.action = 'Access';
                            this.message = 'Permission';
                        }
                    }
                }
            },
            async run(action) {
                if(this.busy || !navigator.userActivation.isActive) return;
                this.busy = true;
                try {
                    const key = readKpex(this.password);
                    if(action === 'Access' && !await requestSite(key.rp, this.origin)) throw Error();
                    if(action === 'Prepare') await prepare(key, this.pending.target);
                    if(action === 'Cancel') await cancel(this.pending);
                    if(action === 'Enroll') await enroll();
                    if(action === 'Approve') {
                        await approve(key, this.pending);
                        this.message = 'Sent';
                        this.waiting = false;
                        this.action = '';
                        clearTimeout(this.timer);
                    } else await this.refresh();
                } catch {
                    this.message = 'Failed';
                } finally {
                    this.busy = false;
                }
            }
        }
    };
</script>

<style scoped>
    .passkey {
        border: 1px solid var(--element-hover-bg-color);
        border-radius: 6px;
        margin: 8px .5rem;
        padding: 10px;
        overflow-wrap: anywhere;
        line-height: 1.4;
    }
    p { margin: 7px 0 10px; }
    strong { font-size: 1.05rem; }
    div { font-family: var(--font-family-mono); }
    button {
        border-radius: 5px;
        padding: 6px 10px;
        border: 1px solid var(--element-hover-bg-color);
        background: var(--element-hover-bg-color);
        color: inherit;
        cursor: pointer;
        margin-right: 5px;
    }
    button:first-of-type {
        border-color: transparent;
        background: var(--element-active-hover-fg-color);
        color: var(--button-hover-fg-color);
    }
    button:hover, button:focus-visible { text-decoration: underline; }
</style>
