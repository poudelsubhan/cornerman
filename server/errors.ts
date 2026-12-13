import type { ApiError } from '../shared/contracts'

/** A refusal the browser may see. The message is fixed text, never details from a failure. */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 404 | 413 | 429 | 503,
    readonly code: ApiError['error']['code'],
    message: string,
  ) {
    super(message)
  }
}

export const badRequest = (message = 'That request is not valid.') =>
  new HttpError(400, 'bad_request', message)
export const notFound = () => new HttpError(404, 'not_found', 'Not found.')
