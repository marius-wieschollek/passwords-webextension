export default new class ShadowDomHelper {

    /**
     * querySelectorAll that also searches inside open shadow roots
     *
     * @param {String} selector
     * @param {Document|ShadowRoot} root
     * @return {Element[]}
     */
    querySelectorAll(selector, root = document) {
        let matches = Array.from(root.querySelectorAll(selector));

        for(let element of root.querySelectorAll('*')) {
            if(element.shadowRoot) {
                matches.push(...this.querySelectorAll(selector, element.shadowRoot));
            }
        }

        return matches;
    }

    /**
     * querySelector that also searches inside open shadow roots
     *
     * @param {String} selector
     * @param {Document|ShadowRoot} root
     * @return {Element|null}
     */
    querySelector(selector, root = document) {
        let match = root.querySelector(selector);
        if(match !== null) return match;

        for(let element of root.querySelectorAll('*')) {
            if(element.shadowRoot) {
                match = this.querySelector(selector, element.shadowRoot);
                if(match !== null) return match;
            }
        }

        return null;
    }

    /**
     * getElementById that also searches inside open shadow roots
     *
     * @param {String} id
     * @param {Document|ShadowRoot} root
     * @return {Element|null}
     */
    getElementById(id, root = document) {
        // Prefer a light-DOM match in document order
        if(root.getElementById) {
            let match = root.getElementById(id);
            if(match !== null) return match;
        }
        return this.querySelector('[id="' + CSS.escape(id) + '"]', root);
    }

    /**
     * Find the first password input on the page, piercing open shadow
     * roots (e.g. apps like Gramps Web that render their login form
     * inside the shadow DOM of a web component)
     *
     * @return {Element|null}
     */
    findPasswordField() {
        return this.querySelector('input[type="password"]');
    }

    /**
     * Whether the document contains at least one open shadow root
     *
     * @param {Document|ShadowRoot} root
     * @return {Boolean}
     */
    hasOpenShadowRoot(root = document) {
        for(let element of root.querySelectorAll('*')) {
            if(element.shadowRoot) return true;
        }
        return false;
    }
}
