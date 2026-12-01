export class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function handleError(logger) {
  return (error, _req, res, next) => {
    if (res.headersSent) return next(error);

    let problem = error;
    if (error.type === 'entity.parse.failed') {
      problem = new HttpError(400, 'INVALID_JSON', 'The request body must contain valid JSON.');
    } else if (error.type === 'entity.too.large') {
      problem = new HttpError(413, 'BODY_TOO_LARGE', 'The request body is too large.');
    } else if (error.type === 'charset.unsupported' || error.type === 'encoding.unsupported') {
      problem = new HttpError(415, 'UNSUPPORTED_BODY', 'The request body encoding is unsupported.');
    } else if (error.type === 'request.aborted' || error.type === 'request.size.invalid') {
      problem = new HttpError(400, 'INVALID_REQUEST', 'The request body could not be read.');
    } else if (!(error instanceof HttpError)) {
      logger.error('Unhandled API error.');
      problem = new HttpError(500, 'INTERNAL_ERROR', 'Something went wrong. Try again later.');
    }

    const { status, code, message, fields } = problem;
    res.status(status).json({ error: { code, message, ...(fields && { fields }) } });
  };
}
