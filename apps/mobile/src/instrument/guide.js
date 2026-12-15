import { boardArt, sensorArt, shortName, icon } from './hardware';
import { connectionMap, closeUp } from './pinMap';

// The host keeps this session while moving between tabs and drill-down pages.
// A setup change discards both the position and the hardware confirmation.
export function createGuide({ btn, ic, sheet, go, linkRow, render, val, inspect }) {
  let position = -1;
  const done = new Set();
  const move = (next) => () => {
    position = next;
    render();
  };
  const reset = () => {
    position = -1;
    done.clear();
  };
  const warning = '<div class="disconnect row">' + icon('info', 15) + 'Keep power disconnected.</div>';
  const circuit = () => linkRow('Circuit diagram', 'Advanced', go('circuit'), 'chip');

  function view(plan, s, m, issues) {
    const { connections: wires, hardware, board, external, preparation, included } = plan;
    const n = wires.length;
    const start = position < 0;
    const review = position === n;
    const ad = s.id === 'ad8232';
    const parts = external
      .map((p) =>
        btn(
          `<span class="grow">${p.id} · ${p.kind === 'C' ? 'Capacitor' : 'Resistor'}</span><b>${val(p)}</b>` +
            icon('next', 15),
          () => inspect(p),
          'entry',
        ),
      )
      .join('');
    const allWires = () =>
      wires
        .map((item, i) =>
          btn(
            `<span class="number ${done.has(i) ? 'ok' : ''}">${done.has(i) ? icon('ok', 20) : i + 1}</span>
        <span class="grow">${item.from.label} → ${item.part ? item.part.id + ' → ' : ''}${item.to.label}
        <small>${item.part ? val(item.part) + (item.part.kind === 'C' ? ' capacitor' : ' resistor') : item.title}</small></span>` +
              icon('next', 16),
            move(i),
            'entry' + (i === position ? ' hot' : ''),
            `${done.has(i) ? 'Reviewed, ' : ''}Wire ${i + 1}, ${item.title}, ${item.from.label} to ${item.to.label}${item.part ? ' via ' + val(item.part) : ''}`,
          ),
        )
        .join('');
    const restart = () => {
      reset();
      render();
    };
    const summary = () => allWires() + circuit() + btn('Restart guide', restart, 'primary secondary');
    const primary = (label, action) => btn(label + icon('arrow', 19), action, 'primary');
    const footer = (button) =>
      '<footer>' +
      (!start ? ic('back', move(position - 1), position ? 'Previous wire' : 'Preparation', 'disc') : '') +
      button +
      '</footer>';

    if (start) {
      const list = (items) =>
        items.length ? '<ul class="tips">' + items.map((x) => '<li>' + x + '</li>').join('') + '</ul>' : '';
      return {
        body:
          `<h1 class="task">${ad ? 'Which AD8232 do you have?' : 'Before you start'}</h1>
          <p>Match your hardware to these photos and check the printed pin labels.</p>
          <div class="identify photo-${s.id}"><div>${sensorArt(s)}${hardware}</div>
          ${btn(boardArt(m) + '<span>' + board + ' ' + icon('down', 15) + '</span>', go('setup'), '', 'Change board, ' + board)}</div>` +
          warning +
          list(preparation) +
          (ad ? linkRow('I have the bare chip', 'Reference circuit', go('circuit'), 'chip') : '') +
          issues +
          '<h2>What you need</h2>' +
          '<p>Jumper wires' +
          (external.length ? ' and a breadboard' : '') +
          '.</p>' +
          list(included) +
          parts +
          (!ad ? circuit() : ''),
        foot: footer(primary(ad ? 'I have the SparkFun board' : 'Start first wire', move(0))),
      };
    }

    if (review) {
      const next = wires.findIndex((_, i) => !done.has(i));
      return {
        body:
          `<h1 class="task">Review connections</h1><p>${hardware} · ${board}</p>` +
          warning +
          '<p>Match every pin, part and voltage to your build. Check marks show your progress only.</p>' +
          issues +
          summary(),
        foot: footer(
          next < 0
            ? primary('View firmware', go('firmware'))
            : primary('Continue wire ' + (next + 1), move(next)),
        ),
      };
    }

    const item = wires[position];
    const end = (term) =>
      `<span><small>${term.kind === 'junction' ? 'Breadboard' : term.kind === 'board' ? m.name : shortName(s)}</small><b>${term.label}</b></span>`;
    const zoom = () => sheet('Pin close-up', closeUp(item.from, s, m) + closeUp(item.to, s, m) + warning);
    const showList = () => sheet('All wires', '<p>' + hardware + ' · ' + board + '</p>' + summary());
    const advance = () => {
      done.add(position);
      move(position + 1)();
    };
    return {
      body:
        '<div class="track">' +
        wires
          .map((_, i) => '<i class="' + (i === position || done.has(i) ? 'done' : '') + '"></i>')
          .join('') +
        `</div><div class="spread wire-count"><b class="hot">Wire ${position + 1} of ${n}</b>${btn(icon('list', 16) + 'All wires', showList, 'muted')}</div>
        <h1 class="task" aria-live="polite">${item.title}</h1>
        <p>${item.part ? '<b>' + item.part.id + ' · ' + val(item.part) + '</b> — ' : ''}${item.instruction}</p>` +
        warning +
        btn(
          connectionMap(s, m, item, item.part ? val(item.part) : ''),
          zoom,
          'wire-map',
          'Enlarge pin locations',
        ) +
        '<div class="spread ends">' +
        end(item.from) +
        (item.part ? '<strong class="via">via ' + item.part.id + '</strong>' : icon('arrow')) +
        end(item.to) +
        '</div>',
      foot: footer(primary(position === n - 1 ? 'Review connections' : 'Next wire', advance)),
    };
  }
  return {
    view,
    reset,
    active: () => position >= 0,
  };
}
