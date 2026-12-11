// Erreur métier avec code stable (renvoyé au client) et statut HTTP.
export class GameError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
