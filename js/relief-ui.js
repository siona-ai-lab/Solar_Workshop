(function (root) {
  root.SolarReliefUI = function (change, invalidate) {
    const checkbox = document.getElementById('use-relief');
    const notice = document.getElementById('relief-notice');
    const status = document.getElementById('relief-status');
    const retry = document.getElementById('retry-relief');
    const translate = message => root.SolarI18n?.t(message) || message;
    let key, project, loader, controller, data, message;
    function render() {
      checkbox.checked = !!project.simulation.relief;
      notice.hidden = !checkbox.checked || !message;
      status.hidden = !message;
      status.textContent = translate(message || '');
      retry.hidden = !checkbox.checked || !message || !!controller;
    }
    function sync(current) {
      project = current;
      const next = JSON.stringify(current.simulation.relief &&
        current.fields.map(f => [f.id, f.center, f.widthM, f.lengthM]));
      if (next !== key) {
        key = next;
        controller?.abort();
        controller = null;
        data = null;
        message = '';
        if (current.simulation.relief && current.fields.length) {
          const request = new AbortController();
          controller = request;
          message = 'Chargement du relief…';
          loader ??= root.SolarRelief.load(new URL('.local-data/relief/index.json', document.baseURI));
          loader(current.fields, request.signal).then(result => {
            if (controller !== request) return;
            data = result;
            message = result.missing ? 'Couverture du relief incomplète.' : '';
          }).catch(() => {
            if (controller === request) message = 'Données locales du relief indisponibles.';
          }).finally(() => {
            if (controller !== request) return;
            controller = null;
            invalidate();
            render();
          });
        }
      }
      render();
    }
    checkbox.onchange = () => change(p => { p.simulation.relief = checkbox.checked; });
    retry.onclick = () => { key = undefined; invalidate(); sync(project); };
    return { sync, data: () => data };
  };
})(globalThis);
