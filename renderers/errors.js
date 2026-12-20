export class RenderError extends Error {
  constructor(key, params = {}) {
    super(key);
    this.name = 'RenderError';
    this.params = params;
  }
}
