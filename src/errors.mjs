/** A problem the person can fix. Printed as plain text, without a stack trace. */
export class UserError extends Error {
  /**
   * @param {string} message What went wrong.
   * @param {string} [fix] How to fix it.
   */
  constructor(message, fix) {
    super(message);
    this.name = "UserError";
    this.fix = fix;
  }
}
