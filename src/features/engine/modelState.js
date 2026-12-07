// Cache / download state of one precision, derived from useModel().
// state: 'loading' | 'cached' | 'error' | 'idle'; fraction drives the progress fill (scaleX).
export function modelState(model, precision) {
  const job = precision && model.job?.precision === precision ? model.job : null;
  const cached = Boolean(precision && model.cached[precision]);
  // Only a failed download marks the line as failed (a failed removal leaves the files as they were).
  const failed = Boolean(precision && model.error?.precision === precision && model.error.action !== 'remove');
  const fraction = job?.total ? Math.min(1, job.loaded / job.total) : 0;
  return {
    job,
    cached,
    busy: Boolean(model.job) && !job,
    fraction,
    percent: Math.floor(fraction * 100),
    state: job ? 'loading' : cached ? 'cached' : failed ? 'error' : 'idle',
  };
}
