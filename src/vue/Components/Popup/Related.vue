<template>
    <div class="related-container">
        <passkey v-if="primaryKey" :key="primaryKey.getId()" :password="primaryKey"/>
        <password-list :passwords="passwords" :menus="false"/>
        <translate tag="div" class="no-results" say="NoRelatedPasswords" v-if="passwords.length === 0"/>
    </div>
</template>

<script>
    import Passkey from '@vue/Components/Password/Passkey';
    import {isPasskeyEntry} from '@js/Helper/CredentialKind.mjs';
    import Translate from '@vue/Components/Translate';
    import MessageService from '@js/Services/MessageService';
    import PasswordList from '@vue/Components/List/PasswordList';
    import SettingsService from '@js/Services/SettingsService';

    export default {
        components: {Translate, PasswordList, Passkey},
        computed: {
            primaryKey() {
                const keys = this.passwords.filter(isPasskeyEntry);
                return keys.length === 1 ? keys[0] : null;
            }
        },
        data() {
            return {
                hasSearch: false,
                interval : null,
                tab      : null,
                passwords: []
            };
        },

        mounted() {
            this.reloadData();
        },

        activated() {
            this.reloadData();
            this.interval = setInterval(() => {this.reloadData();}, 2000);

            SettingsService.getValue('popup.related.search')
                           .then((value) => {
                               if(value) {
                                   document.addEventListener('keypress', this.search);
                                   this.hasSearch = true;
                               }
                           });
        },

        deactivated() {
            if(this.hasSearch) {
                document.removeEventListener('keypress', this.search);
                this.hasSearch = false;
            }
            if(this.interval) {
                clearInterval(this.interval);
                this.interval = null;
            }
        },

        methods: {
            reloadData() {
                MessageService
                    .send({type: 'password.related'})
                    .then((r) => {
                        let payload = r.getPayload();
                        if(payload.tab !== this.tab || this.passwords.length !== payload.passwords.length ||
                           payload.passwords.some((entry, i) => entry.getId() !== this.passwords[i].getId())) {
                            this.passwords = payload.passwords;
                            this.tab = payload.tab;
                        }
                    });
            },
            search(event) {
                if(document.getElementsByClassName("password-details-view").length === 0) {
                    this.$emit('search', event.key);
                }
            }
        }
    };
</script>

<style lang="scss">
.related-container {
    .no-results {
        line-height : 3rem;
        text-align  : center;
    }
}
</style>