'use strict';
importScripts('../geometry.js?v=annual-1.12-a', '../project.js?v=annual-1.12-a', '../terrain.js?v=annual-1.12-a', 'facade.js?v=annual-1.12-a', 'building-mask.js?v=annual-1.12-a', 'relief.js?v=annual-1.12-a', 'sun.js?v=annual-1.12-a', 'reflection.js?v=annual-1.12-a', 'annual.js?v=annual-1.12-a');
self.onmessage = ({ data }) => {
  const { id, project, year } = data;
  try {
    const iterator = SolarAnnual.run({...SolarProject.validateProject(project),buildingData:project.buildingData,reliefData:project.reliefData}, year);
    let step, sent = 0;
    while (!(step = iterator.next()).done) {
      if (performance.now() - sent >= 100) {
        self.postMessage({ id, type: 'progress', ...step.value }); sent = performance.now();
      }
    }
    self.postMessage({ id, type: 'result', result: step.value });
  } catch (error) { self.postMessage({ id, type: 'error', message: error.message }); }
};
