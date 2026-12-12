const { inspect } = require('node:util');

function errorDetails(error) {
  return {
    code: error?.code ?? null,
    name: error?.name,
    message: String(error?.message ?? error),
    stack: error?.stack,
    stage: error?.stage,
    status: error?.status,
    errno: error?.errno,
    syscall: error?.syscall,
    path: error?.path,
    signal: error?.signal,
    stdout: Buffer.isBuffer(error?.stdout) ? error.stdout.toString('utf8') : error?.stdout,
    stderr: Buffer.isBuffer(error?.stderr) ? error.stderr.toString('utf8') : error?.stderr,
    rawValue: error?.rawValue ?? (typeof error === 'number' ? error : undefined),
    filename: error?.filename,
    line: error?.line,
    column: error?.column,
    cause: error?.cause === undefined ? undefined : inspect(error.cause, {
      depth: null, maxStringLength: null, maxArrayLength: null,
    }),
  };
}

function reportError(component, stage, error, context={}) {
  console.error(new Date().toISOString(), 'ERROR', JSON.stringify({
    ...errorDetails(error), component, stage: error?.stage ?? stage, ...context,
  }));
}

module.exports = { errorDetails, reportError };
