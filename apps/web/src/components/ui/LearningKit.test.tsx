import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayTile, LessonTile, ProgressBar, ReadAloudButton, TimeTile } from './LearningKit';

describe('Learning design foundation', () => {
  it('keeps unavailable times disabled with an accessible explanation', () => {
    const html = renderToStaticMarkup(<TimeTile unavailable>18:00</TimeTile>);
    expect(html).toContain('disabled');
    expect(html).toContain('Hết chỗ');
    expect(renderToStaticMarkup(<DayTile selected>Thứ hai</DayTile>)).toContain('aria-pressed="true"');
  });

  it('clamps progress and labels it for assistive technology', () => {
    const html = renderToStaticMarkup(<ProgressBar value={12} max={4} label="Bài đã học" />);
    expect(html).toContain('value="4"');
    expect(html).toContain('aria-label="Bài đã học"');
  });

  it('describes lesson states without relying on color', () => {
    expect(renderToStaticMarkup(<LessonTile state="locked" title="Animals" />)).toContain('Sắp mở');
    expect(renderToStaticMarkup(<LessonTile state="completed" title="Animals" />)).toContain('Đã xong');
  });

  it('does not show speech controls before a Vietnamese voice is available', () => {
    expect(renderToStaticMarkup(<ReadAloudButton contentId="lesson" />)).toBe('');
  });
});
