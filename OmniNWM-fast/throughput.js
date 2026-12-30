// Read the published benchmark table so the chart and the accessible fallback agree.
(() => {
  const panel = document.querySelector('.throughput');
  const table = document.querySelector('.speed-data');
  const chart = panel.querySelector('.speed-rows');
  const reference = panel.querySelector('select');

  const models = [];
  for (const row of table.querySelectorAll('tr:not(.group,.columns)')) {
    const [value, unit] = row.cells[3].textContent.split(' ');
    if (row.dataset.stage) {
      const rate = panel.querySelector('[data-stage="'+row.dataset.stage+'"] dd');
      const suffix = document.createElement('small');
      suffix.textContent = unit;
      rate.append(value, suffix);
    } else {
      const name = row.cells[0].textContent;
      const steps = row.cells[2].textContent;
      const ours = row.classList.contains('featured');
      models.push({name, steps, ours, fps: Number(value)});
      if (!ours) reference.add(new Option(name, value, false, name === 'OmniDreams'));
    }
  }

  const scale = Math.ceil(Math.max(...models.map(model => model.fps)) / 5) * 5;
  const ticks = panel.querySelector('.dial-ticks');
  const degrees = fps => -120 + 240 * fps / scale;
  for (let i = 0; i <= scale * 4; i++) {
    const major = i % 20 === 0;
    const angle = degrees(i / 4);
    const mark = document.createElementNS(ticks.namespaceURI, 'path');
    mark.setAttribute('d', 'M180 19v-' + (major ? 12 : i % 4 === 0 ? 8 : 4));
    mark.setAttribute('transform', 'rotate(' + angle + ' 180 164)');
    if (major) {
      mark.setAttribute('class', 'major');
      const text = document.createElementNS(ticks.namespaceURI, 'text');
      const radians = angle * Math.PI / 180;
      text.setAttribute('x', 180 + 109 * Math.sin(radians));
      text.setAttribute('y', 168 - 109 * Math.cos(radians));
      text.textContent = i / 4;
      ticks.append(text);
    }
    ticks.append(mark);
  }

  let selected = models.find(model => model.ours && model.steps === '4');
  function update() {
    const {name, steps, fps} = selected;
    for (const model of models) model.button.setAttribute('aria-pressed', String(model === selected));
    panel.style.setProperty('--angle', degrees(fps) + 'deg');
    panel.style.setProperty('--unfilled', 100 - 100 * fps / scale);
    panel.querySelector('.dial-number').textContent = fps.toFixed(2);
    panel.querySelector('.dial-model').textContent = selected.ours && steps === '4' ? name : name + ' · ' + steps + ' steps';
    panel.querySelector('output').value = (fps / Number(reference.value)).toFixed(2) + '×';
  }
  models.sort((a,b) => b.fps - a.fps);
  for (const model of models) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = model.ours ? 'speed-row ours' : 'speed-row';
    button.innerHTML = '<span class="speed-name"></span><span class="speed-steps"></span>' +
      '<span class="speed-track" aria-hidden="true"><i></i></span><b></b>';
    button.querySelector('.speed-name').textContent = model.name;
    button.querySelector('.speed-steps').textContent = model.steps + ' steps';
    button.querySelector('b').textContent = model.fps.toFixed(2) + ' FPS';
    button.style.setProperty('--percent', 100 * model.fps / scale + '%');
    button.onclick = () => { selected = model; update(); };
    chart.append(button);
    model.button = button;
  }
  reference.onchange = update;
  update();
  table.open = false;
  panel.hidden = false;
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    panel.classList.add('waiting');
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        panel.classList.remove('waiting');
        observer.disconnect();
      }
    });
    observer.observe(panel);
  }
})();
