import {createElement as h} from 'react';

export const episodeNumber = (number) => String(number).padStart(2, '0');

export function SceneCard({episode, scene, active, index, number, kind, total}) {
  const diagram = h('ol', {className: 'flow'}, scene.flow.map((item, step) =>
    h('li', {key: item, className: step === active ? 'active' : undefined},
      h('span', {className: 'node', 'aria-hidden': true}), h('span', null, item))));

  return h('div', {
    className: kind === 'short' ? 'card portrait' : 'card landscape',
    style: {'--accent': episode.accent},
  },
  h('header', null,
    h('span', {className: 'brand'}, 'MIKROTIK ', h('span', null, '/'), ' ROUTEROS 7'),
    h('span', {className: 'episode'}, `${episodeNumber(number)} · ${episode.label}`)),
  h('main', null,
    h('div', {className: 'copy'},
      h('div', {className: 'scene-title'}, index === 0 && kind === 'main' ? episode.title : scene.title),
      h('div', {className: 'takeaway'}, scene.takeaway)),
    diagram),
  scene.code && h('pre', {className: 'command'},
    h('span', {'aria-hidden': true}, '›'), h('code', null, scene.code)),
  h('footer', null,
    h('span', null, 'ek-deus.github.io ', h('span', {className: 'footer-divider'}, '/'),
      ' ', h('span', {className: 'series'}, 'Практика RouterOS')),
    h('div', {className: 'progress', 'aria-label': `Сцена ${index + 1} из ${total}`},
      Array.from({length: total}, (_, step) => h('span', {
        key: step, className: step <= index ? 'filled' : undefined,
      })))));
}
