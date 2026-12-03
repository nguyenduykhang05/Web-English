import { useState } from 'react';
import { ArrowLeft, CalendarDays, CalendarPlus, Check, Clock, Ticket, Video } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useUIStore } from '@/stores/useUIStore';
import { getInitials } from '@/lib/utils';
import { Panel } from './Panel';
import { Button } from './Button';
import { DayTile, TimeTile } from './LearningKit';
import { ErrorNotice, LoadingSkeleton } from './States';

interface Slot {
  id: string;
  dateIso: string;
  dateLabel: string;
  timeSlot: string;
  endTimeSlot?: string;
}
interface Booked {
  id: string;
  title: string;
  dateLabel: string;
  timeRange: string;
  teacherName: string;
  status: string;
  teacherJoinedAt?: string;
  roomState?: { isOpen: boolean };
}
interface BookingProps {
  teacher?: { id: string; name: string };
  slots: Slot[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onBook: () => Promise<boolean>;
  busy: boolean;
  balance: number | null;
  occupied: boolean;
  booked: Booked[];
  scheduleState: 'loading' | 'ready' | 'error';
  slotState: 'loading' | 'ready' | 'error';
  onRetry: () => void;
  onRetrySlots: () => void;
  onReschedule: (id: string) => void;
  duration: number;
  recurring: boolean;
  trial: boolean;
  onOptions: () => void;
}

export function bookingDate(date: string, vi: boolean) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const instant = new Date(date + 'T12:00:00Z');
  if (!Number.isFinite(instant.getTime())) return date;
  return new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    timeZone: 'UTC',
  }).format(instant);
}

export function BookingOverview(props: BookingProps) {
  const vi = useUIStore((s) => s.lang === 'vi');
  const [params, setParams] = useSearchParams();
  const booking = params.get('view') === 'book';
  const [next, ...later] = props.booked;

  const newBooking = (
    <Link
      className={next ? 'action-link primary' : 'hero-link'}
      to="?view=book"
    >
      <CalendarPlus aria-hidden="true" />
      <span>{vi ? 'Đặt buổi mới' : 'Book a class'}</span>
    </Link>
  );

  function renderSession(session: Booked, first: boolean) {
    return (
      <article
        key={session.id}
        data-session-id={session.id}
        className={`learning-card bg-surface p-5 sm:p-6 border-2 border-hairline rounded-[28px] lesson-row${first ? ' next-booking' : ''}`}
      >
        <div className="lesson-time">
          <CalendarDays aria-hidden="true" />
          <strong className="text-lg">{bookingDate(session.dateLabel, vi)}</strong>
          <span className="text-base text-ink-secondary">{session.timeRange}</span>
        </div>
        <div className="lesson-content">
          <h2>{session.title}</h2>
          <p>{session.teacherName}</p>
          {first && session.roomState?.isOpen && (
            <p role="status" className="mt-1 inline-flex items-center gap-1.5 bg-[#FFF1C2] text-[#1F2A44] px-3 py-1 rounded-full text-sm font-extrabold">
              {session.teacherJoinedAt
                ? vi
                  ? 'Thầy cô đã vào lớp'
                  : 'Your teacher has joined'
                : vi
                  ? 'Phòng học đã mở'
                  : 'Your classroom is open'}
            </p>
          )}
        </div>
        <div className="study-actions">
          {first && (
            <Link className="hero-link" to={`/classroom/${session.id}`}>
              <Video aria-hidden="true" />
              <span>{vi ? 'Đến phòng học' : 'Go to class'}</span>
            </Link>
          )}
          {session.status === 'scheduled' && (
            <Button variant="secondary" onClick={() => props.onReschedule(session.id)}>
              {vi ? 'Đổi lịch' : 'Reschedule'}
            </Button>
          )}
        </div>
      </article>
    );
  }

  return (
    <section className="learning-overview study-flow schedule-flow">
      {booking ? (
        <>
          <Link className="study-text-action" to="/student/booking">
            <ArrowLeft aria-hidden="true" />
            <span>{vi ? 'Lịch học của em' : 'My schedule'}</span>
          </Link>
          <h1>{vi ? 'Đặt buổi mới' : 'Book a class'}</h1>
          <BookingForm
            key={(props.teacher?.id ?? '') + '-' + props.duration}
            {...props}
            onBooked={() => setParams({}, { replace: true })}
          />
        </>
      ) : (
        <>
          <div className="study-title-row">
            <h1>{vi ? 'Lịch học của em' : 'My schedule'}</h1>
            {next && newBooking}
          </div>
          {props.scheduleState === 'error' ? (
            <ErrorNotice
              message={vi ? 'Chưa tải được lịch học.' : 'Your schedule could not be loaded.'}
              onRetry={props.onRetry}
            />
          ) : props.scheduleState === 'loading' ? (
            <LoadingSkeleton rows={2} />
          ) : next ? (
            <>
              <h2 className="study-subheading">
                {vi ? 'Buổi học tiếp theo' : 'Your next class'}
              </h2>
              {renderSession(next, true)}
              {later.length > 0 && (
                <details className="practice-picker">
                  <summary>
                    {vi ? 'Các buổi sau' : 'Later classes'} ({later.length})
                  </summary>
                  <div className="study-flow pt-2">
                    {later.map((session) => renderSession(session, false))}
                  </div>
                </details>
              )}
            </>
          ) : (
            <Panel className="study-flow">
              <h2>{vi ? 'Em chưa có lịch học mới' : 'No upcoming classes'}</h2>
              {newBooking}
            </Panel>
          )}
        </>
      )}
    </section>
  );
}

function BookingForm(props: BookingProps & { onBooked: () => void }) {
  const vi = useUIStore((s) => s.lang === 'vi');
  const [choice, setChoice] = useState('');
  const selected = props.slots.find(
    (slot) => slot.id === choice && slot.id === props.selectedId,
  );
  const teacherInitial = getInitials(props.teacher?.name || 'GV', 'G');

  const book = async () => {
    if (selected && (await props.onBook())) props.onBooked();
  };

  return (
    <div className="booking-form learning-two-columns">
      {/* Left Card: 1. Teacher -> 2. Day -> 3. Time (english-app/public/student-booking.html lines 37-72) */}
      <Panel className="rounded-[32px] p-6 sm:p-7 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <span className="step-number-badge">1</span>
            <h2 className="m-0 text-[24px]">
              {vi ? 'Giáo viên của con' : 'Your teacher'}
            </h2>
          </div>
          <div className="rounded-[22px] bg-[#FFF8EC] dark:bg-subtle border-2 border-hairline p-3.5 flex flex-wrap items-center gap-3.5">
            <span
              className="w-14 h-14 shrink-0 rounded-full bg-[#FFC93C] text-[#1F2A44] flex items-center justify-center font-extrabold text-[26px]"
              style={{ fontFamily: 'var(--font-heading)' }}
              aria-hidden="true"
            >
              {teacherInitial}
            </span>
            <div className="flex-1 min-w-[160px]">
              <strong
                className="block text-[21px] font-extrabold text-ink leading-tight"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                {props.teacher?.name || (vi ? 'Chưa chọn giáo viên' : 'No teacher selected')}
              </strong>
              <span className="text-[15px] font-bold text-ink-secondary">
                {props.duration} {vi ? 'phút' : 'minutes'}
                {props.trial && (vi ? ' · Học thử miễn phí' : ' · Free trial')}
                {props.recurring &&
                  !props.trial &&
                  (vi ? ' · Lặp lại hằng tuần (4 buổi)' : ' · Weekly (4 classes)')}
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={props.onOptions}>
              {vi ? 'Đổi tuỳ chọn' : 'Options'}
            </Button>
          </div>
        </div>

        {props.slotState === 'error' ? (
          <ErrorNotice
            message={
              vi ? 'Chưa tải được giờ trống.' : 'Available times could not be loaded.'
            }
            onRetry={props.onRetrySlots}
          />
        ) : props.slotState === 'loading' ? (
          <LoadingSkeleton rows={2} />
        ) : !props.slots.length || props.occupied ? (
          <p className="text-ink-secondary">
            {vi
              ? 'Giáo viên chưa có giờ trống hoặc đã kín lịch 1-1.'
              : 'No times are available for this teacher.'}
          </p>
        ) : (
          <BookingTimePicker
            slots={props.slots}
            selectedId={selected?.id}
            busy={props.busy}
            stepStart={2}
            onSelect={(id) => {
              setChoice(id);
              if (id) props.onSelect(id);
            }}
          />
        )}
      </Panel>

      {/* Right Blue Summary Card (english-app/public/student-booking.html lines 74-82) */}
      <div className="booking-summary">
        <div className="text-lg font-bold text-white/90">
          {vi ? 'Buổi học của con' : 'Lesson summary'}
        </div>
        <div
          className="text-[32px] font-extrabold leading-tight text-white"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          {selected
            ? bookingDate(selected.dateLabel, vi)
            : vi
              ? 'Chọn ngày và giờ nhé'
              : 'Pick a day & time'}
        </div>
        <div
          className="text-[28px] font-extrabold leading-tight text-white/95"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          {selected
            ? selected.endTimeSlot
              ? `${selected.timeSlot} – ${selected.endTimeSlot}`
              : selected.timeSlot
            : '– – : – –'}
        </div>
        <div className="text-lg font-bold text-white/90">
          {vi ? 'Học với ' : 'With '}
          {props.teacher?.name || (vi ? 'giáo viên 1-1' : '1-on-1 teacher')}
        </div>

        <div className="flex items-center gap-2.5 bg-white text-[#1F2A44] rounded-2xl px-4 py-2.5 text-base font-extrabold">
          <Ticket className="h-5 w-5 text-[#2A62E0] shrink-0" aria-hidden="true" />
          <span>
            {props.trial
              ? vi
                ? 'Buổi học thử · không trừ gói'
                : 'Trial session · free'
              : props.balance !== null
                ? vi
                  ? `Gói học còn ${props.balance} buổi.`
                  : `Sessions remaining: ${props.balance}.`
                : vi
                  ? 'Kiểm tra số buổi trong gói'
                  : 'Session balance'}
          </span>
        </div>

        <button
          type="button"
          disabled={!selected || props.busy}
          onClick={() => void book()}
          className="h-20 rounded-[24px] bg-white text-[#2A62E0] shadow-[0_6px_0_#AFC6F8] flex items-center justify-center gap-3 font-extrabold text-[28px] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed active:translate-y-0.5"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          <Check className="h-8 w-8 stroke-[3]" aria-hidden="true" />
          <span>
            {props.busy
              ? vi
                ? 'Đang đặt…'
                : 'Booking…'
              : vi
                ? 'Đặt lịch học'
                : 'Confirm booking'}
          </span>
        </button>
      </div>
    </div>
  );
}

export function BookingTimePicker({
  slots,
  selectedId,
  busy,
  onSelect,
  stepStart = 1,
}: {
  slots: Slot[];
  selectedId?: string;
  busy: boolean;
  onSelect: (id: string) => void;
  stepStart?: number;
}) {
  const vi = useUIStore((s) => s.lang === 'vi');
  const [date, setDate] = useState('');
  const dates = [...new Map(slots.map((slot) => [slot.dateIso, slot.dateLabel])).entries()];
  const times = slots.filter((slot) => slot.dateIso === date);
  return (
    <div className="study-flow booking-time-picker">
      <fieldset>
        <legend>
          <span className="step-number-badge">{stepStart}</span>
          <span>{vi ? 'Chọn ngày' : 'Choose a day'}</span>
        </legend>
        <div className="day-picker">
          {dates.map(([id, label]) => (
            <DayTile
              key={id}
              selected={id === date}
              disabled={busy}
              onClick={() => {
                setDate(id);
                onSelect('');
              }}
            >
              {bookingDate(label, vi)}
            </DayTile>
          ))}
        </div>
      </fieldset>
      {times.length > 0 && (
        <fieldset>
          <legend>
            <span className="step-number-badge">{stepStart + 1}</span>
            <span>{vi ? 'Chọn giờ' : 'Choose a time'}</span>
          </legend>
          <div className="time-picker">
            {times.map((slot) => (
              <TimeTile
                key={slot.id}
                selected={slot.id === selectedId}
                disabled={busy}
                onClick={() => onSelect(slot.id)}
              >
                {slot.id === selectedId ? (
                  <Check className="h-5 w-5 stroke-[3]" aria-hidden="true" />
                ) : (
                  <Clock className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{slot.timeSlot}</span>
              </TimeTile>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
