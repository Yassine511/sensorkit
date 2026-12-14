'use dom';

import type { DOMProps } from 'expo/dom';
import { useEffect, useRef } from 'react';
import type { Settings } from '../state/settings';
import { mount } from './instrument';
import fonts from './fonts';

interface Props {
  route: string;
  sensor: string;
  settings: Settings;
  dark: boolean;
  android: boolean;
  backRequest: number;
  navigate: (target: string, id?: string) => Promise<void>;
  localBack: (enabled: boolean) => Promise<void>;
  external: (url: string) => Promise<void>;
  save: (settings: Settings) => Promise<void>;
  ready: () => Promise<void>;
  dom?: DOMProps;
}

export default function Display(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const view = useRef<ReturnType<typeof mount> | null>(null);
  const library = useRef<{ query: string; category: string; sort: number; scroll: number } | undefined>(
    undefined,
  );
  const current = useRef(props);
  const previous = useRef(props);
  useEffect(() => {
    current.current = props;
  });
  useEffect(() => {
    const node = document.createElement('div');
    node.style.height = '100%';
    container.current!.append(node);
    const instance = mount(
      node,
      {
        save: (value: Settings) => current.current.save(value),
        navigate: (target: string, id = '') => current.current.navigate(target, id),
        external: (url: string) => current.current.external(url),
        localBack: (enabled: boolean) => current.current.localBack(enabled),
      },
      { ...current.current, library: library.current },
    );
    view.current = instance;
    current.current.ready();
    return () => {
      if (props.route === 'library') library.current = instance.libraryState();
      instance.dispose();
    };
  }, [props.route, props.sensor]);

  useEffect(() => {
    const prev = previous.current;
    if (props.dark !== prev.dark || JSON.stringify(props.settings) !== JSON.stringify(prev.settings)) {
      view.current?.update(props.settings, props.dark);
    }
    if (prev.backRequest !== props.backRequest) view.current?.back();
    previous.current = props;
  }, [props]);
  return (
    <>
      <style>{fonts}</style>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
    </>
  );
}
