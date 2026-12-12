import AbstractPasswordPaste from "@js/Client/PasswordPaste/AbstractPasswordPaste";

export default class TumblrPasswordPaste extends AbstractPasswordPaste {

    canHandle() {
        return location.origin === 'https://www.tumblr.com' &&
            !this._passwordPasteRequest.isAutofill();
    }

    async handle() {
        let emailField = document.querySelector('input[name="email"]');
        if(!emailField) {
            let loginButton = document.querySelector('button.zn53i, button.CKAFB, [style="background-color: rgb(124, 92, 255); color: rgb(255, 255, 255);"] button:nth-child(2)');
            this._simulateClick(loginButton);

            try {
                let continueButton = await this._waitForElement('button.dKGjO');
                this._simulateClick(continueButton);
                emailField = await this._waitForElement('input[name="email"]');
            } catch (e) {
                return false;
            }
        }

        this._insertTextIntoField(emailField, this._passwordPasteRequest.getUser());
        // Only needed for the old two-step login. The current form shows both fields at once,
        // and pressing Enter here would submit it with an empty password.
        if(!this._isVisible('input[name="password"]')) {
            this._simulateEnter(emailField);
        }
        let passwordField = await this._waitForElement('input[name="password"]');
        this._insertTextIntoField(passwordField, this._passwordPasteRequest.getPassword());

        if(this._passwordPasteRequest.isSubmit()) {
            await this._wait(1000);
            this._submitForm(passwordField);
        }

        return true;
    }

    /**
     * Tumblr rejects logins submitted via a simulated Enter key press with a
     * "wrong credentials" error, so submit the form through its login button instead.
     *
     * @param {HTMLInputElement} passwordField
     * @private
     */
    _submitForm(passwordField) {
        let form         = passwordField.form,
            submitButton = form?.querySelector('button[type="submit"], input[type="submit"]');

        if(form && submitButton && typeof form.requestSubmit === 'function') {
            form.requestSubmit(submitButton);
        } else if(submitButton) {
            this._simulateClick(submitButton);
        } else {
            this._simulateEnter(passwordField);
        }
    }
}