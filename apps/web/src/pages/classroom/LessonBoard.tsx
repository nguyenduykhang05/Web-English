import { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
export function LessonBoard({
  words,
  onRead,
}: {
  words: { id: string; term: string; correction: string }[];
  onRead: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState('');
  const word = words[Math.min(index, Math.max(0, words.length - 1))];
  useEffect(
    () => () => {
      window.speechSynthesis?.cancel();
    },
    [],
  );
  const listen = () => {
    if (!word || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(word.term);
    speech.lang = 'en-US';
    speech.rate = 0.8;
    window.speechSynthesis.speak(speech);
  };
  if (!word)
    return (
      <section className="workspace-empty" aria-label="Bài học từ vựng">
        <h2>Chưa có từ vựng trong buổi học</h2>
        <p>Giáo viên có thể thêm từ và nội dung cần sửa trong phần ghi chú buổi học.</p>
      </section>
    );
  return (
    <section className="workspace-panel" aria-label="Bài học từ vựng">
      <p>
        Từ {Math.min(index + 1, words.length)} / {words.length}
      </p>
      <h2 className="text-3xl font-bold my-5">{word.term}</h2>
      <p>{word.correction}</p>
      <button type="button" className="workspace-button my-4" onClick={listen}>
        <Volume2 size={18} />
        Nghe phát âm
      </button>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => {
            setIndex(index - 1);
            setMessage('');
          }}
        >
          Từ trước
        </button>
        <button
          type="button"
          onClick={() => {
            onRead();
            setMessage('Đã luyện từ này trong buổi học.');
          }}
        >
          Đã luyện từ này
        </button>
        <button
          type="button"
          disabled={index >= words.length - 1}
          onClick={() => {
            setIndex(index + 1);
            setMessage('');
          }}
        >
          Từ tiếp theo
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
