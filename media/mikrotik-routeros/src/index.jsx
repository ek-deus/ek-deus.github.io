import React from 'react';
import {Composition, Folder, Sequence, registerRoot, useCurrentFrame} from 'remotion';
import {episodes, formats, fps} from './episodes.mjs';
import timing from './timing.json';
import {SceneCard, episodeNumber} from './card.mjs';
import './style.css';

function Scene({episode, scene, duration, index, number, kind, total}) {
  const frame = useCurrentFrame();
  const active = Math.min(scene.flow.length - 1, Math.floor(frame * scene.flow.length / duration));
  return (
    <SceneCard episode={episode} scene={scene} active={active} index={index}
      number={number} kind={kind} total={total} />
  );
}

function Episode({episodeId, kind}) {
  const number = episodes.findIndex((episode) => episode.id === episodeId) + 1;
  const episode = episodes[number - 1];
  const segments = timing[`${episodeId}-${kind}`];
  let start = 0;

  return episode[kind].map((scene, index) => {
    const segment = segments[index];
    const from = start;
    start += segment.frames;
    return (
      <Sequence key={scene.title} name={scene.title} from={from} durationInFrames={segment.frames}>
        <Scene episode={episode} scene={scene} duration={segment.frames} index={index}
          number={number} kind={kind} total={segments.length} />
      </Sequence>
    );
  });
}

function Root() {
  return episodes.map((episode, index) => (
    <Folder key={episode.id} name={`Episode-${episodeNumber(index + 1)}`}>
      {Object.entries(formats).map(([kind, dimensions]) => {
        const id = `${episode.id}-${kind}`;
        return (
          <Composition key={id} id={id} component={Episode} fps={fps}
            width={dimensions.width} height={dimensions.height}
            durationInFrames={timing[id].reduce((total, scene) => total + scene.frames, 0)}
            defaultProps={{episodeId: episode.id, kind}} />
        );
      })}
    </Folder>
  ));
}

registerRoot(Root);
