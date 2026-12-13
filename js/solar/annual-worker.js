'use strict';
importScripts('../geometry.js?v=annual-1.8', '../project.js?v=annual-1.8', '../terrain.js?v=annual-1.8', 'building-mask.js?v=annual-1.8', 'relief.js?v=annual-1.8', 'sun.js?v=annual-1.8', 'reflection.js?v=annual-1.8', 'annual.js?v=annual-1.8');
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
