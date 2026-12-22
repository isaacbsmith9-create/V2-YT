// Core domain types. Every record has a stable id and timestamps.
export type Priority = 1 | 2 | 3; // 1 = highest
export type LifeCategory = 'physical' | 'basketball' | 'academics' | 'productivity' | 'personal' | 'recovery';
export const LIFE_CATEGORIES: LifeCategory[] = ['physical', 'basketball', 'academics', 'productivity', 'personal', 'recovery'];
export const CATEGORY_LABEL: Record<LifeCategory, string> = {
  physical: 'Physical', basketball: 'Basketball', academics: 'Academics',
  productivity: 'Productivity', personal: 'Personal Dev', recovery: 'Recovery',
};

export type Source = 'measured' | 'manual' | 'calculated' | 'estimated';

export interface Task {
  id: string;
  title: string;
  due: string | null;        // YYYY-MM-DD
  priority: Priority;
  category: LifeCategory;
  done: boolean;
  doneOn: string | null;     // YYYY-MM-DD when completed
  createdAt: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;              // YYYY-MM-DD
  start: string;             // HH:MM
  end: string;               // HH:MM
  category: LifeCategory;
}

export type HabitFrequency = 'daily' | 'weekdays';
export interface Habit {
  id: string;
  name: string;
  group: string;             // e.g. Morning, Training, Evening
  frequency: HabitFrequency;
  createdAt: string;         // YYYY-MM-DD
}

export interface DailyLog {
  date: string;              // YYYY-MM-DD, one per day
  sleepHours: number | null;
  energy: number | null;     // 1-5
  soreness: number | null;   // 1-5 (5 = very sore)
  fatigue: number | null;    // 1-5 (5 = exhausted)
  hydrationMl: number | null;
  proteinG: number | null;
}

export type SessionType = 'shooting' | 'skill' | 'strength' | 'conditioning' | 'game';
export interface TrainingSession {
  id: string;
  date: string;
  type: SessionType;
  minutes: number;
  rpe: number;               // 1-10
}

export interface HabitLog { habitId: string; date: string }

export interface HubState {
  version: 1;
  tasks: Task[];
  events: CalendarEvent[];
  habits: Habit[];
  habitLogs: HabitLog[];
  dailyLogs: DailyLog[];
  sessions: TrainingSession[];
  settings: { hydrationTargetMl: number; sleepTargetHours: number };
}
