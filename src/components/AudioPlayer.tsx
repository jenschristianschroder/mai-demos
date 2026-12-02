import { useEffect, useRef } from 'react';

export function AudioPlayer({ audio, label }: { audio: Blob; label: string }) {
  const player = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const element = player.current;
    const url = URL.createObjectURL(audio);
    if (element) element.src = url;
    return () => {
      if (element) { element.pause(); element.removeAttribute('src'); element.load(); }
      URL.revokeObjectURL(url);
    };
  }, [audio]);
  return <audio ref={player} controls preload="metadata" aria-label={label} />;
}
