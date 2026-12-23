export class DuplicateError extends Error {
  constructor() {
    super('duplicate');
    this.name = 'DuplicateError';
  }
}
export class VersionConflictError extends Error {
  constructor() {
    super('version conflict');
    this.name = 'VersionConflictError';
  }
}
export class NotFoundError extends Error {
  constructor() {
    super('not found');
    this.name = 'NotFoundError';
  }
}
export class InvalidStateError extends Error {
  constructor() {
    super('invalid state');
    this.name = 'InvalidStateError';
  }
}
/** A bundle failed validation. Carries the plain-language problems for the admin to fix. */
export class BundleInvalidError extends Error {
  constructor(public readonly problems: string[]) {
    super('bundle invalid');
    this.name = 'BundleInvalidError';
  }
}
