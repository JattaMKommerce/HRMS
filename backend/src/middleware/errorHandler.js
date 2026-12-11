const errorHandler = (err, req, res, next) => {
  console.error(err.stack || err);

  // Upload errors (wrong file type, too large) and CORS refusals are the caller's fault, not a crash.
  let statusCode = err.status || err.statusCode;
  if (!statusCode && (err.name === 'MulterError' || /format|upload field/i.test(err.message || ''))) statusCode = 400;
  if (!statusCode && /^CORS error/.test(err.message || '')) statusCode = 403;
  if (!statusCode) statusCode = res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;

  // Never show database internals (table/column names, SQL) to the browser.
  const message = err.sqlMessage || err.sql
    ? 'Something went wrong on the server. Please try again.'
    : (err.message || 'Internal Server Error');

  res.status(statusCode).json({
    success: false,
    message,
    errors: process.env.NODE_ENV === 'production' ? null : err.stack
  });
};

module.exports = errorHandler;
