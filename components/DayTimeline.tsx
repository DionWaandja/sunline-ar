"use client";

import { memo, useCallback, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { clamp } from "@/lib/astro";
import { dayFraction, timelineClock, timelineRange, type DayTimeline as DayTimelineData } from "@/lib/day";

type Props = {
  timeline: DayTimelineData;
  /** Selected instant (absolute). */
  selected: Date;
  live: boolean;
  onScrub: (minutes: number) => void;
  onNow: () => void;
};

const TIME_MAX = 1439;

function percent(time: Date | null, dayStart: Date, dayEnd: Date): number | null {
  if (!time) return null;
  return clamp(dayFraction(time, dayStart, dayEnd) * 100, 0, 100);
}

/**
 * The day at a glance: sunrise, solar noon, sunset, moonrise, moonset, golden
 * hour and blue hour on one track. Drag the handle (or use the arrow keys) to
 * move the selected time through the day.
 */
function DayTimeline({ timeline, selected, live, onScrub, onNow }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const { dayStart, dayEnd } = timeline;
  const handlePercent = clamp(dayFraction(selected, dayStart, dayEnd) * 100, 0, 100);
  const selectedMinutes = clamp(Math.floor(dayFraction(selected, dayStart, dayEnd) * 1440), 0, TIME_MAX);

  const scrubFromClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const fraction = clamp((clientX - rect.left) / rect.width, 0, 1);
      onScrub(clamp(Math.round(fraction * 1440), 0, TIME_MAX));
    },
    [onScrub],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    draggingRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is optional */
    }
    scrubFromClientX(event.clientX);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    scrubFromClientX(event.clientX);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* capture may already be released */
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = selectedMinutes - (event.shiftKey ? 15 : 1);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") next = selectedMinutes + (event.shiftKey ? 15 : 1);
    else if (event.key === "PageDown") next = selectedMinutes - 30;
    else if (event.key === "PageUp") next = selectedMinutes + 30;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TIME_MAX;
    if (next === null) return;
    event.preventDefault();
    onScrub(clamp(next, 0, TIME_MAX));
  };

  const band = (range: { start: Date; end: Date } | null, className: string, key: string) => {
    if (!range) return null;
    const from = percent(range.start, dayStart, dayEnd);
    const to = percent(range.end, dayStart, dayEnd);
    if (from === null || to === null || to <= from) return null;
    return <span key={key} className={`tl-band ${className}`} style={{ left: `${from}%`, width: `${to - from}%` }} />;
  };

  const marker = (time: Date | null, className: string, label: string, key: string) => {
    const at = percent(time, dayStart, dayEnd);
    if (at === null) return null;
    return (
      <span
        key={key}
        className={`tl-mark ${className}`}
        style={{ left: `${at}%` }}
        title={`${label} ${timelineClock(time)}`}
        aria-hidden="true"
      />
    );
  };

  const events: Array<{ key: string; glyph: string; label: string; time: Date | null; tone: "sun" | "moon" }> = [
    { key: "sunrise", glyph: "↑", label: "Sunrise", time: timeline.sunrise, tone: "sun" },
    { key: "noon", glyph: "☉", label: "Solar noon", time: timeline.solarNoon, tone: "sun" },
    { key: "sunset", glyph: "↓", label: "Sunset", time: timeline.sunset, tone: "sun" },
    { key: "moonrise", glyph: "↑", label: "Moonrise", time: timeline.moonrise, tone: "moon" },
    { key: "moonset", glyph: "↓", label: "Moonset", time: timeline.moonset, tone: "moon" },
  ];

  return (
    <section className="tl" aria-label="Timeline of the day">
      <div className="tl-head">
        <span className="kicker">Day timeline</span>
        <div className="tl-head-right">
          <span className="tl-selected" aria-hidden="true">
            {timelineClock(selected)}
          </span>
          <button type="button" className={live ? "tl-now is-live" : "tl-now"} onClick={onNow} aria-pressed={live}>
            {live ? <i className="live-dot" aria-hidden="true" /> : null}
            Now
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="tl-track"
        role="slider"
        tabIndex={0}
        aria-label="Time of day"
        aria-valuemin={0}
        aria-valuemax={TIME_MAX}
        aria-valuenow={selectedMinutes}
        aria-valuetext={`${timelineClock(selected)}${live ? ", live" : ", planning"}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        onKeyDown={handleKeyDown}
      >
        <span className="tl-track-bg" aria-hidden="true" />
        <span className="tl-axis" aria-hidden="true" />
        {band(timeline.blueMorning, "is-blue", "blue-m")}
        {band(timeline.blueEvening, "is-blue", "blue-e")}
        {band(timeline.goldenMorning, "is-gold", "gold-m")}
        {band(timeline.goldenEvening, "is-gold", "gold-e")}
        {marker(timeline.sunrise, "is-sunrise", "Sunrise", "m-sunrise")}
        {marker(timeline.solarNoon, "is-noon", "Solar noon", "m-noon")}
        {marker(timeline.sunset, "is-sunset", "Sunset", "m-sunset")}
        {marker(timeline.moonrise, "is-moonrise", "Moonrise", "m-moonrise")}
        {marker(timeline.moonset, "is-moonset", "Moonset", "m-moonset")}
        <span className="tl-handle" style={{ left: `${handlePercent}%` }} aria-hidden="true">
          <i className="tl-knob" />
        </span>
      </div>

      <div className="tl-ticks" aria-hidden="true">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>24:00</span>
      </div>

      <dl className="tl-events">
        {events.map((event) => (
          <div key={event.key} className={`tl-event tone-${event.tone}`}>
            <dt>
              <i aria-hidden="true">{event.glyph}</i>
              {event.label}
            </dt>
            <dd>{timelineClock(event.time)}</dd>
          </div>
        ))}
      </dl>

      <div className="tl-legend">
        <span>
          <i className="swatch swatch-gold" aria-hidden="true" />
          Golden {timelineRange(timeline.goldenMorning)}
          {timeline.goldenEvening ? ` · ${timelineRange(timeline.goldenEvening)}` : ""}
        </span>
        <span>
          <i className="swatch swatch-blue" aria-hidden="true" />
          Blue {timelineRange(timeline.blueMorning)}
          {timeline.blueEvening ? ` · ${timelineRange(timeline.blueEvening)}` : ""}
        </span>
      </div>
    </section>
  );
}

export default memo(DayTimeline);
