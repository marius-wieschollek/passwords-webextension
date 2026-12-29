<template>
    <button v-if="code" class="totp" type="button" @click="copy" :title="label">
        <span>TOTP</span><strong>{{ code }}</strong><span>{{ seconds }} s</span>
        <span>{{ copied ? '✓' : label }}</span>
    </button>
</template>

<script>
    import {parseTotp, totp} from '@js/Helper/Totp.mjs';
    import LocalisationService from '@js/Services/LocalisationService';

    export default {
        props: ['password'],
        data() {
            return {code: '', seconds: 0, copied: false, label: LocalisationService.translate('CopyTotp')};
        },
        mounted() {
            const config = parseTotp(this.password.getNotes(), this.password.getCustomFields());
            if(!config || this.password.isTrashed()) return;
            let expires = 0;
            const tick = async() => {
                if(Date.now() >= expires || Date.now() < expires - config.period * 1000) {
                    this.copied = false;
                    this.code = '';
                    try {
                        const current = await totp(config);
                        this.code = current.code;
                        expires = current.expires;
                    } catch { return; }
                }
                this.seconds = Math.ceil((expires - Date.now()) / 1000);
                if(!this.stopped) this.timer = setTimeout(tick, 1000 - Date.now() % 1000);
            };
            tick();
        },
        beforeDestroy() {
            this.stopped = true;
            clearTimeout(this.timer);
        },
        methods: {
            async copy() {
                try {
                    const config = parseTotp(this.password.getNotes(), this.password.getCustomFields());
                    const {code} = await totp(config);
                    await navigator.clipboard.writeText(code);
                    this.copied = this.code === code;
                } catch { this.copied = false; }
            }
        }
    };
</script>

<style scoped>
    .totp {
        display: flex;
        align-items: center;
        justify-content: space-between;
        box-sizing: border-box;
        width: calc(100% - 1rem);
        padding: 10px;
        margin: 8px .5rem;
        border: 1px solid var(--element-hover-bg-color);
        border-radius: 6px;
        color: inherit;
        background: var(--element-hover-bg-color);
        cursor: pointer;
    }
    .totp:hover, .totp:focus-visible { border-color: var(--element-active-fg-color); }
    .totp span:last-child { color: var(--element-active-hover-fg-color); font-weight: bold; }
    strong { font: bold 18px monospace; letter-spacing: 1px; }
</style>
