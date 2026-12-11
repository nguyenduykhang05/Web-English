import { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import type { ApiMediaSegmentDto } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from './Button';

export function SentencePlayer({
  segment,
  source,
  rate = 0.95,
}: {
  segment: ApiMediaSegmentDto;
  source?: string;
  rate?: number;
}) {
  const vi = useUIStore(s => s.lang === 'vi');
  const [showMeaning, setShowMeaning] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const request = useRef<object | null>(null);

  useEffect(() => {
    const player = audio.current;
    return () => {
      request.current = null;
      player?.pause();
      if (utterance.current) window.speechSynthesis.cancel();
    };
  }, []);

  const toggle = async () => {
    const id = {};
    request.current = id;
    const player = audio.current;
    setFailed(false);
    if (playing) {
      player?.pause();
      if (utterance.current) window.speechSynthesis.cancel();
      utterance.current = null;
      setPlaying(false);
      return;
    }
    setPlaying(true);
    if (player) {
      try {
        player.currentTime = segment.startSec;
        player.playbackRate = rate;
        await player.play();
        return;
      } catch {
        if (id !== request.current) return;
      }
    }
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setFailed(true);
      setPlaying(false);
      return;
    }
    const speech = new SpeechSynthesisUtterance(segment.textEn);
    speech.lang = 'en-US';
    speech.rate = rate;
    const finish = (error: boolean) => {
      if (id !== request.current) return;
      utterance.current = null;
      setFailed(error);
      setPlaying(false);
    };
    speech.onend = () => finish(false);
    speech.onerror = () => finish(true);
    utterance.current = speech;
    window.speechSynthesis.speak(speech);
  };

  return <div className="listening-card">
    {source && <audio ref={audio} src={source} preload="none" onEnded={() => setPlaying(false)}
      onTimeUpdate={event => {
        const player = event.currentTarget;
        if (!player.paused && player.currentTime >= segment.endSec) {
          player.pause();
          setPlaying(false);
        }
      }} />}
    <p lang="en" className="listening-sentence">{segment.textEn}</p>
    <Button onClick={() => void toggle()}>
      {playing ? <Square aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
      {playing ? (vi ? 'Dừng nghe' : 'Stop') : (vi ? 'Nghe câu' : 'Play sentence')}
    </Button>
    {segment.textVi && <button type="button" className="study-text-action" aria-expanded={showMeaning}
      onClick={() => setShowMeaning(!showMeaning)}>{showMeaning ? (vi ? 'Ẩn nghĩa' : 'Hide meaning') : (vi ? 'Xem nghĩa' : 'Show meaning')}</button>}
    {showMeaning && <p lang="vi">{segment.textVi}</p>}
    {failed && <p role="status">{vi ? 'Chưa phát được âm thanh. Em hãy bấm Nghe câu để thử lại.' : 'Audio could not play. Press Play sentence to retry.'}</p>}
  </div>;
}
