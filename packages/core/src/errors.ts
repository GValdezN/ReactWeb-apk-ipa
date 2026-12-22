/** Error esperado: se muestra al usuario con una pista, sin volcado de pila. */
export class MobileError extends Error {
  readonly code: string;
  readonly hint: string | undefined;
  constructor(code: string, message: string, hint?: string) {
    super(message);
    this.name = 'MobileError';
    this.code = code;
    this.hint = hint;
  }
}

export function isMobileError(e: unknown): e is MobileError {
  return e instanceof MobileError;
}
