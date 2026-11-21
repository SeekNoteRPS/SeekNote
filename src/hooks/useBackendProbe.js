// Course edition: report WASM only after real initialization.
export function useBackendProbe(initialized = false) {
  return { backend: initialized ? 'wasm' : 'checking', reason: 'course', initialized };
}
