export type ExamCountdown = {
  totalMilliseconds: number;
  isPast: boolean;
  approximateWeeks: number;
  days: number;
  hours: number;
  minutes: number;
};

const minuteMs = 60 * 1000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;
const weekMs = 7 * dayMs;

export function getExamCountdown(examDatetime: string, now: Date): ExamCountdown {
  const exam = new Date(examDatetime);
  const totalMilliseconds = exam.getTime() - now.getTime();
  const isPast = !Number.isFinite(exam.getTime()) || totalMilliseconds <= 0;
  const remaining = Math.max(0, totalMilliseconds);
  const days = Math.floor(remaining / dayMs);
  const hours = Math.floor((remaining % dayMs) / hourMs);
  const minutes = Math.floor((remaining % hourMs) / minuteMs);

  return {
    totalMilliseconds,
    isPast,
    approximateWeeks: remaining / weekMs,
    days,
    hours,
    minutes
  };
}

// Example cases:
// getExamCountdown("2026-07-15T09:00:00", new Date("2026-07-08T09:00:00")).days === 7
// getExamCountdown("2026-07-15T09:00:00", new Date("2026-07-15T10:00:00")).isPast === true
