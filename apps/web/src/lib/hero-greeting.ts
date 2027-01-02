import { copy } from '../copy';

export function heroGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return copy.home.greetingMorning;
  if (hour < 17) return copy.home.greetingAfternoon;
  return copy.home.greetingEvening;
}
