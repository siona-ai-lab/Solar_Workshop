/* Cancellable execution. The generation guard also rejects queued late messages. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./annual.js'));
  else root.SolarAnnualRunner = factory(root.SolarAnnual);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Annual) {
  'use strict';
  return function createRunner(platform = globalThis) {
    let generation = 0, worker = null, timer = null;
    function cancel() {
      generation++;
      if (worker) worker.terminate();
      worker = null;
      if (timer !== null) platform.clearTimeout(timer);
      timer = null;
    }
    function start(project, year, callbacks) {
      cancel();
      const id = generation;
      const deliver = (type, value) => {
        if (generation !== id) return;
        if (type !== 'progress') {
          if (worker) worker.terminate();
          worker = null; generation++;
        }
        callbacks[type]?.(value);
      };
      if (platform.Worker && platform.location?.protocol !== 'file:') {
        try { worker = new platform.Worker('js/solar/annual-worker.js?v=' + Annual.VERSION); } catch (_) { worker = null; }
      }
      if (worker) {
        worker.onmessage = ({ data }) => {
          if (data.id !== id) return;
          if (data.type === 'result') deliver('result', data.result);
          else if (data.type === 'progress') deliver('progress', data.progress);
          else if (data.type === 'error') deliver('error', new Error(data.message));
        };
        worker.onerror = () => deliver('error', new Error('Le calcul en arrière-plan a échoué. Vérifiez les fichiers locaux, ou ouvrez l’atelier depuis un serveur HTTP local.'));
        try { worker.postMessage({ id, project, year }); } catch (error) { deliver('error', error); }
      } else {
        // file:// and environments without Worker: identical generator, time-sliced.
        const iterator = Annual.run(project, year);
        const tick = () => {
          timer = null;
          if (generation !== id) return;
          try {
            const limit = platform.performance.now() + 25;
            let step;
            do {
              step = iterator.next();
              if (step.done) { deliver('result', step.value); return; }
            } while (platform.performance.now() < limit);
            deliver('progress', step.value.progress);
            if (generation === id) timer = platform.setTimeout(tick, 0);
          } catch (error) { deliver('error', error); }
        };
        timer = platform.setTimeout(tick, 0);
      }
    }
    return Object.freeze({ start, cancel });
  };
});
