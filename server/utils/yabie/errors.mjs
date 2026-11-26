// Login failure with a machine-readable code and the step where it stopped. Messages never contain secrets.
export class YabieLoginError extends Error {
  /**
   * @param {string} code  no-credentials | bad-credentials | twofactor | captcha | form-changed | unexpected-page |
   *                       state-mismatch | oauth-error | no-code | token-failed | timeout | network | no-browser | …
   * @param {string} message
   * @param {string} [step] where the flow stopped (authorize, username, password, login, callback, token)
   */
  constructor(code, message, step) {
    super(step ? `${message} (steg: ${step})` : message)
    this.code = code
    this.step = step ?? null
  }
}
