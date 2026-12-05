export type PaperCode = string;
export type Budget = 30 | 45 | 60 | 90 | 120;
export type MilestoneType = 'practical' | 'admit-card' | 'pre-board' | 'result';
export type ExamInput = { subject: string; date: string; time: string };
export type Exam = Readonly<ExamInput & { id: string; presetCode?: PaperCode; readinessCheckedAt?: number }>;
export type MilestoneInput = { title: string; type: MilestoneType; date: string; time?: string | null };
export type Milestone = Readonly<Required<MilestoneInput> & { id: string }>;
export type TopicInput = { title: string; targetDate: string; minutes?: number };
export type Topic = Readonly<Required<TopicInput> & {
  id: string;
  examId: string;
  completedAt: number | null;
  completionMinutes?: number | null;
  revisionFlag?: boolean;
  revisionSnoozedUntil?: number | null;
  lastReviewedAt?: number | null;
  studyLog?: readonly Readonly<{ date: string; minutes: number }>[];
}>;
export type BoardlineState = Readonly<{
  dailyBudgetMinutes: Budget;
  exams: readonly Exam[];
  milestones: readonly Milestone[];
  topics: readonly Topic[];
}>;
export type BoardlineStore = {
  getSnapshot(): BoardlineState;
  subscribe(listener: () => void): () => void;
  addExam(input: ExamInput): string;
  updateExam(id: string, patch: Partial<ExamInput>): void;
  removeExam(id: string): void;
  addMilestone(input: MilestoneInput): string;
  updateMilestone(id: string, patch: Partial<MilestoneInput>): void;
  removeMilestone(id: string): void;
  addTopic(examId: string, input: TopicInput): string;
  addTopics(examId: string, inputs: readonly TopicInput[]): string[];
  logStudyMinutes(id: string, minutes: number): void;
  updateTopic(id: string, patch: Partial<TopicInput>): void;
  setTopicDone(id: string, done: boolean): void;
  setPreparedTopics(examId: string, completedIds: readonly string[]): void;
  setRevisionFlag(id: string): void;
  snoozeRevision(id: string): void;
  recordRevision(id: string): void;
  removeTopic(id: string): void;
  setDailyBudget(minutes: Budget): void;
  importCbsePapers(codes: readonly PaperCode[]): string[];
};
export type DashboardExam = Exam & {
  startsAt: number;
  status: 'upcoming' | 'started';
  countdown: { days: number; hours: number; minutes: number };
};
export type StudyBlock = {
  examId: string;
  subject: string;
  topicId: string;
  title: string;
  minutes: number;
  partial: boolean;
  resumed: boolean;
  remainingMinutes: number;
  reason: string;
};
export type Warning =
  | { type: 'close-exams'; examIds: [string, string]; message: string }
  | { type: 'overdue-topic'; examIds: [string]; message: string; topicId: string }
  | { type: 'workload'; examIds: [string]; message: string; shortfallMinutes: number };
export type Dashboard = {
  today: string;
  exams: DashboardExam[];
  nextExam: DashboardExam | null;
  milestones: Milestone[];
  subjects: {
    examId: string;
    subject: string;
    topics: (Topic & { minutesStudied: number; remainingMinutes: number })[];
    completedCount: number;
    totalCount: number;
    progressPercent: number | null;
    pendingMinutes: number;
  }[];
  warnings: Warning[];
  recommendations: StudyBlock[];
  completedTodayMinutes: number;
  loggedTodayMinutes: number;
  pendingTopicCount: number;
  scheduledMinutes: number;
};
export type StudyResource = {
  type: 'video' | 'material' | 'search';
  title: string;
  provider: string;
  url: string;
};
export type ScheduledStudyBlock = StudyBlock & {
  id: string;
  startsAt: number;
  endsAt: number;
  summary: string;
  description: string;
  googleCalendarUrl: string;
};

export const CBSE_PRESET: readonly Readonly<ExamInput & { code: PaperCode }>[];
export const CBSE_PAPERS: readonly Readonly<ExamInput & { code: PaperCode; grade: 10 | 12; paperCode: string; group: string }>[];
export const CBSE_DATE_SHEET: string;
export function createBoardlineStore(options?: {
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  now?: () => number;
}): BoardlineStore;
export function deriveDashboard(state: BoardlineState, now?: number): Dashboard;
export function getStudyResources(exam: Pick<Exam, 'subject' | 'presetCode'>): StudyResource[];
export function buildCalendarFile(state: BoardlineState, now?: number): string;
export function scheduleStudyBlocks(
  dashboard: Dashboard,
  options: { startTime: string; gapMinutes?: number },
  now?: number,
): ScheduledStudyBlock[];
export function buildStudyCalendarFile(blocks: readonly ScheduledStudyBlock[], now?: number): string;
