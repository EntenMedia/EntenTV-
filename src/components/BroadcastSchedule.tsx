import {Bell, BellRing, Play} from 'lucide-react';
import {SCHEDULE_BY_DAY, type ScheduleDay, type ScheduleSlot} from '../data/program';

interface BroadcastScheduleProps {
  activeDay: ScheduleDay;
  onSelectDay: (day: ScheduleDay) => void;
  reminders: string[];
  onToggleReminder: (slotId: string) => void;
  onOpenShow: (showId: string) => void;
}

const DAYS: ScheduleDay[] = ['Heute', 'Morgen', 'Wochenende'];

export function BroadcastSchedule({
  activeDay,
  onSelectDay,
  reminders,
  onToggleReminder,
  onOpenShow,
}: BroadcastScheduleProps) {
  const slots: ScheduleSlot[] = SCHEDULE_BY_DAY[activeDay];

  return (
    <section
      id="programm"
      className="mx-auto max-w-[1360px] scroll-mt-20 px-6 py-20 lg:px-10"
    >
      <div className="flex flex-col gap-6 border-b border-white/10 pb-8 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-medium text-[#F2B705]">Sendeplan</p>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#E8EDF2] sm:text-4xl">
            Programmübersicht
          </h2>
        </div>

        <div
          role="tablist"
          aria-label="Sendetag auswählen"
          className="inline-flex w-fit items-center gap-1 rounded-lg bg-[#13181E] p-1"
        >
          {DAYS.map((day) => {
            const isActive = day === activeDay;
            return (
              <button
                key={day}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectDay(day)}
                className={`cursor-pointer rounded-md px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                  isActive
                    ? 'bg-[#E8EDF2] text-[#0B0E11]'
                    : 'text-[#98A4B3] hover:text-[#E8EDF2]'
                }`}
              >
                {day}
              </button>
            );
          })}
        </div>
      </div>

      <div className="divide-y divide-white/8">
        {slots.map((slot) => {
          const isReminded = reminders.includes(slot.id);
          return (
            <div
              key={slot.id}
              className="group grid grid-cols-1 items-center gap-4 py-5 transition-colors hover:bg-white/[0.02] md:grid-cols-[96px_1fr_auto] md:gap-8 md:px-3"
            >
              <div className="font-mono text-lg font-medium text-[#E8EDF2] tabular-nums">
                {slot.time}
              </div>

              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => onOpenShow(slot.showId)}
                  className="cursor-pointer text-left font-display text-xl font-semibold text-[#E8EDF2] transition-colors group-hover:text-[#F2B705]"
                >
                  {slot.title}
                </button>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#98A4B3]">
                  {slot.description}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#98A4B3]">
                  <span>{slot.format}</span>
                  <span aria-hidden="true">·</span>
                  <span>{slot.channel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{slot.duration}</span>
                </div>
              </div>

              <div className="flex items-center gap-3 md:justify-end">
                <button
                  type="button"
                  onClick={() => onToggleReminder(slot.id)}
                  aria-pressed={isReminded}
                  className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                    isReminded
                      ? 'border-[#F2B705]/50 bg-[#F2B705]/12 text-[#F2B705]'
                      : 'border-white/12 text-[#E8EDF2] hover:bg-white/6'
                  }`}
                >
                  {isReminded ? (
                    <BellRing className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Bell className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{isReminded ? 'Erinnert' : 'Erinnern'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenShow(slot.showId)}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#192028] px-4 py-2 text-sm font-medium text-[#E8EDF2] whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-[#F2B705] hover:text-[#0B0E11]"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>Ansehen</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
