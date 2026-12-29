/** Something the payer can act on. The message is meant for them. */
export class BasePaymentError extends Error {
  override readonly name = 'BasePaymentError';
  /** Nothing is on its way to the invoice, so there is nothing to finish. */
  readonly noPayment: boolean;

  constructor(message: string, { noPayment = false } = {}) {
    super(message);
    this.noPayment = noPayment;
  }
}
