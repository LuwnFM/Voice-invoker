/* Audio-only candidate detector: no native input or model dependencies. */
(function(root) {
  'use strict';
  function createScreamDetector({ minRms = 0.18, minMs = 220, quietMs = 300, maxMs = 1800 } = {}) {
    let high = 0, quiet = 0, latched = false;
    function reset() { high = 0; quiet = 0; latched = false; }
    function push(samples, rate) {
      if (!samples.length || !Number.isFinite(rate) || rate < 8000) return false;
      let sum = 0, peak = 0, crosses = 0;
      for (let i=0;i<samples.length;i++) {
        const x = samples[i];
        if (!Number.isFinite(x)) { reset(); return false; }
        sum += x*x; peak = Math.max(peak,Math.abs(x));
        if (i && (x >= 0) !== (samples[i-1] >= 0)) crosses++;
      }
      const ms = samples.length * 1000 / rate, rms = Math.sqrt(sum/samples.length);
      const frequency = crosses * rate / (2*samples.length);
      // Reject short transients, DC and broadband noise. Calibration on real speech
      // is still needed; this is deliberately a preview signal, not a cast.
      const candidate = rms >= minRms && peak >= minRms*1.3 && frequency >= 100 && frequency <= 1600;
      if (rms < minRms*0.55) {
        quiet += ms;
        high = 0;
        if (quiet >= quietMs) latched = false;
        return false;
      }
      quiet = 0;
      high = candidate ? high + ms : 0;
      if (!latched && high >= minMs && high <= maxMs) { latched = true; return true; }
      return false;
    }
    return { push, reset };
  }
  if (typeof module !== 'undefined') module.exports = { createScreamDetector };
  else root.createScreamDetector = createScreamDetector;
})(globalThis);
