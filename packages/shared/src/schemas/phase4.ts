import { z } from 'zod';
import { CefrEnum, GoalTypeEnum, HomeworkStatusEnum } from '../enums.js';

export const SkillKeyEnum = z.enum([
  'listening',
  'speaking',
  'reading',
  'writing',
  'vocabulary',
  'grammar',
  'pronunciation',
]);

export const HomeworkTypeEnum = z.enum([
  'multiple_choice',
  'fill_blank',
  'matching',
  'essay',
  'speaking',
]);

export const CreateLessonSchema = z.object({
  slug: z.string().trim().min(2).max(120).toLowerCase(),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).default(''),
  goalType: GoalTypeEnum,
  cefrLevel: CefrEnum,
  skillFocus: SkillKeyEnum,
  durationMinutes: z.number().int().min(10).max(120).default(45),
  contentMarkdown: z.string().trim().min(5).max(15000),
  sourceName: z.string().trim().max(120).optional(),
  sourceUrl: z.string().trim().url().optional(),
  isPublished: z.boolean().default(true),
});

export const TemplateMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).default(''),
  cefrTarget: CefrEnum,
  skillFocus: SkillKeyEnum,
  plannedSessions: z.number().int().min(1).max(40),
});

export const CreatePathTemplateSchema = z.object({
  code: z.string().trim().min(2).max(60).toUpperCase(),
  title: z.string().trim().min(2).max(160),
  goalType: GoalTypeEnum,
  targetCefr: CefrEnum,
  milestones: z.array(TemplateMilestoneSchema).min(1).max(20),
});

export const GenerateLearningPathSchema = z.object({
  studentId: z.string().trim().min(1).optional(),
  templateCode: z.string().trim().max(60).optional(),
  goalType: GoalTypeEnum.optional(),
  targetCefr: CefrEnum.optional(),
});

export const MilestoneDecisionSchema = z.object({
  decision: z.enum(['accepted', 'rejected']),
  editedTitle: z.string().trim().min(2).max(160).optional(),
  editedPlannedSessions: z.number().int().min(1).max(40).optional(),
});

export const UpdateMilestoneProgressSchema = z.object({
  status: z.enum(['pending', 'in_progress', 'completed']),
  completedSessions: z.number().int().min(0).max(100),
});

export const PlanMilestoneItemSchema = z.object({
  id: z.string().trim().max(100).optional(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).default(''),
  cefrTarget: CefrEnum,
  skillFocus: SkillKeyEnum,
  plannedSessions: z.number().int().min(1).max(40),
  status: z.enum(['pending', 'in_progress', 'completed', 'proposed', 'rejected']).optional(),
  source: z.enum(['template', 'rule_engine', 'teacher', 'ai']).optional(),
  aiReason: z.string().trim().max(500).optional(),
});

export const UpdateLearningPathPlanSchema = z.object({
  goalType: GoalTypeEnum.optional(),
  targetCefr: CefrEnum.optional(),
  sessionsPerWeek: z.number().int().min(1).max(7).optional(),
  evaluationNotes: z.string().trim().max(2000).optional(),
  milestones: z.array(PlanMilestoneItemSchema).min(1).max(30),
  suggestedSlots: z
    .array(
      z.object({
        startAt: z.string().datetime(),
        endAt: z.string().datetime(),
        label: z.string().trim().max(120),
      }),
    )
    .max(3)
    .optional(),
  notifyStudent: z.boolean().default(false),
});

export const StartPlacementSchema = z.object({
  targetGoal: GoalTypeEnum.optional(),
});

export const AnswerPlacementStepSchema = z.object({
  questionId: z.string().trim().min(1),
  selectedIndex: z.number().int().min(0).max(3),
});

export const SyncGuestPlacementSchema = z.object({
  cefrResult: CefrEnum,
  overallScore: z.number().min(0).max(100),
  skillScores: z
    .object({
      listening: z.number().min(0).max(100).optional(),
      speaking: z.number().min(0).max(100).optional(),
      reading: z.number().min(0).max(100).optional(),
      writing: z.number().min(0).max(100).optional(),
      vocabulary: z.number().min(0).max(100).optional(),
      grammar: z.number().min(0).max(100).optional(),
      pronunciation: z.number().min(0).max(100).optional(),
    })
    .optional(),
  targetGoal: GoalTypeEnum.optional(),
});
export type SyncGuestPlacementInput = z.infer<typeof SyncGuestPlacementSchema>;

export const HomeworkQuestionSchema = z.object({
  id: z.string().trim().min(1).max(60),
  type: HomeworkTypeEnum,
  prompt: z.string().trim().min(2).max(1000),
  options: z.array(z.string().trim().min(1).max(300)).max(6).optional(),
  correctAnswer: z.string().trim().max(500).optional(),
  pairs: z
    .array(
      z.object({
        left: z.string().trim().min(1).max(200),
        right: z.string().trim().min(1).max(200),
      }),
    )
    .max(10)
    .optional(),
  maxPoints: z.number().int().min(1).max(100).default(10),
});

export const CreateHomeworkSchema = z.object({
  studentId: z.string().trim().min(1),
  sessionId: z.string().trim().min(1).optional(),
  lessonId: z.string().trim().min(1).optional(),
  practiceMediaId: z.string().trim().min(1).max(64).optional(),
  title: z.string().trim().min(2).max(200),
  homeworkType: HomeworkTypeEnum,
  skillFocus: SkillKeyEnum,
  difficultyCefr: CefrEnum.optional(),
  prompt: z.string().trim().min(5).max(3000),
  questions: z.array(HomeworkQuestionSchema).max(30).default([]),
  maxScore: z.number().int().min(10).max(100).default(100),
  dueAt: z.string().datetime().optional(),
  isProposed: z.boolean().default(false),
});

export const SubmitHomeworkSchema = z.object({
  note: z.string().trim().max(5000).optional(),
  audioUrl: z.string().trim().url().optional(),
  answers: z
    .array(
      z.object({
        questionId: z.string().trim().min(1),
        answer: z.string().trim().max(2000),
      }),
    )
    .max(50)
    .default([]),
});

export const GradeHomeworkSchema = z.object({
  score: z.number().min(0).max(100),
  teacherFeedback: z.string().trim().min(2).max(2000),
});

export const ListHomeworkQuerySchema = z.object({
  studentId: z.string().trim().optional(),
  status: HomeworkStatusEnum.optional(),
});

export const CourseExamQuestionSchema = z.object({
  id: z.string().trim().min(1).max(60),
  prompt: z.string().trim().min(2).max(1000),
  options: z.array(z.string().trim().min(1).max(300)).max(6).optional(),
  correctAnswer: z.string().trim().max(500).optional(),
  maxPoints: z.number().int().min(1).max(100).default(20),
});

export const CreateCourseExamSchema = z.object({
  studentId: z.string().trim().min(1),
  enrollmentId: z.string().trim().min(1).optional(),
  milestoneId: z.string().trim().max(100).optional(),
  courseTitle: z.string().trim().min(2).max(200),
  title: z.string().trim().min(2).max(200),
  instructions: z.string().trim().min(5).max(3000),
  targetCefr: CefrEnum.default('B2'),
  passingScore: z.number().int().min(40).max(100).default(70),
  questions: z.array(CourseExamQuestionSchema).max(20).default([]),
  dueAt: z.string().datetime().optional(),
});

export const SubmitCourseExamSchema = z.object({
  studentNotes: z.string().trim().max(5000).optional(),
  speakingAudioUrl: z.string().trim().url().optional(),
  answers: z
    .array(
      z.object({
        questionId: z.string().trim().min(1),
        answer: z.string().trim().max(2000),
      }),
    )
    .max(30)
    .default([]),
});

export const GradeCourseExamSchema = z.object({
  overallScore: z.number().min(0).max(100),
  passingScore: z.number().int().min(40).max(100).optional(),
  passed: z.boolean().optional(),
  cefrResult: CefrEnum.optional(),
  teacherEvaluation: z.string().trim().min(5).max(3000),
  nextSteps: z.string().trim().max(3000).optional(),
  skillScores: z
    .object({
      listening: z.number().min(0).max(100).optional(),
      speaking: z.number().min(0).max(100).optional(),
      reading: z.number().min(0).max(100).optional(),
      writing: z.number().min(0).max(100).optional(),
      vocabulary: z.number().min(0).max(100).optional(),
      grammar: z.number().min(0).max(100).optional(),
      pronunciation: z.number().min(0).max(100).optional(),
    })
    .optional(),
  markEnrollmentCompleted: z.boolean().default(true),
  notifyEmail: z.boolean().default(true),
  notifySms: z.boolean().default(true),
});

export const RetakeCourseExamSchema = CreateCourseExamSchema.omit({
  studentId: true, enrollmentId: true, courseTitle: true,
}).extend({ questions: z.array(CourseExamQuestionSchema).min(1).max(20) });
export type RetakeCourseExamInput = z.infer<typeof RetakeCourseExamSchema>;

export type SkillKey = z.infer<typeof SkillKeyEnum>;
export type HomeworkType = z.infer<typeof HomeworkTypeEnum>;
export type CreateLessonInput = z.infer<typeof CreateLessonSchema>;
export type CreatePathTemplateInput = z.infer<typeof CreatePathTemplateSchema>;
export type GenerateLearningPathInput = z.infer<typeof GenerateLearningPathSchema>;
export type MilestoneDecisionInput = z.infer<typeof MilestoneDecisionSchema>;
export type UpdateMilestoneProgressInput = z.infer<typeof UpdateMilestoneProgressSchema>;
export type UpdateLearningPathPlanInput = z.infer<typeof UpdateLearningPathPlanSchema>;
export type AnswerPlacementStepInput = z.infer<typeof AnswerPlacementStepSchema>;
export type CreateHomeworkInput = z.infer<typeof CreateHomeworkSchema>;
export type SubmitHomeworkInput = z.infer<typeof SubmitHomeworkSchema>;
export type GradeHomeworkInput = z.infer<typeof GradeHomeworkSchema>;
export type CreateCourseExamInput = z.infer<typeof CreateCourseExamSchema>;
export type SubmitCourseExamInput = z.infer<typeof SubmitCourseExamSchema>;
export type GradeCourseExamInput = z.infer<typeof GradeCourseExamSchema>;

export const PlacementQuestionSchema = z.object({
  id: z.string().trim().min(1),
  order: z.number().int().min(1),
  prompt: z.string().trim().min(1),
  questionType: z.enum(['multiple_choice', 'fill_in_blank', 'short_answer', 'audio_response']).default('fill_in_blank'),
  options: z.array(z.string()).optional(),
  correctAnswer: z.string().optional(),
  points: z.number().min(0).default(10),
});

export const PlacementSectionSchema = z.object({
  id: z.string().trim().min(1),
  partNumber: z.number().int().min(1),
  title: z.string().trim().min(1),
  instructions: z.string().trim().default(''),
  audioUrl: z.string().trim().optional(),
  readingPassage: z.string().trim().optional(),
  wordBank: z.array(z.string()).optional(),
  questions: z.array(PlacementQuestionSchema).default([]),
});

export const CreatePlacementTestSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(1000).default(''),
  targetGoal: z.string().trim().default('all'),
  paperLink: z.string().trim().default(''),
  googleFormLink: z.string().trim().default(''),
  instructions: z.string().trim().max(2000).default(''),
  durationMinutes: z.number().int().min(5).max(180).default(30),
  isActive: z.boolean().default(true),
  sections: z.array(PlacementSectionSchema).optional(),
});

export const UpdatePlacementTestSchema = CreatePlacementTestSchema.partial();

export const ConfirmPlacementSubmissionSchema = z.object({
  testId: z.string().trim().min(1),
  submissionNote: z.string().trim().max(1000).optional(),
  googleFormResponseEmail: z.string().trim().email().optional(),
  targetGoal: z.string().trim().optional(),
  answers: z.record(z.string()).optional(),
  antiCheatFlags: z
    .object({
      blurCount: z.number().optional(),
      attemptedScreenCaptureCount: z.number().optional(),
      timeSpentSeconds: z.number().optional(),
    })
    .optional(),
});

export const AssignPlacementSubmissionSchema = z.object({
  teacherId: z.string().trim().min(1),
});

export const GradePlacementSubmissionSchema = z.object({
  overallScore: z.number().min(0).max(100),
  cefrLevel: CefrEnum,
  skillScores: z.object({
    listening: z.number().min(0).max(100).optional(),
    speaking: z.number().min(0).max(100).optional(),
    reading: z.number().min(0).max(100).optional(),
    writing: z.number().min(0).max(100).optional(),
    vocabulary: z.number().min(0).max(100).optional(),
    grammar: z.number().min(0).max(100).optional(),
    pronunciation: z.number().min(0).max(100).optional(),
  }).refine((scores) => Object.values(scores).some((n) => typeof n === 'number'), 'Cần chấm ít nhất một kỹ năng đã đánh giá thực tế'),
  teacherFeedback: z.string().trim().min(5).max(3000),
  strengths: z.array(z.string().trim().max(120)).default([]),
  weaknesses: z.array(z.string().trim().max(120)).default([]),
  recommendedCoursePackage: z.string().trim().optional(),
  recommendedSessionsCount: z.number().int().min(4).max(60).optional(),
  targetCefr: CefrEnum.optional(),
  sessionsPerWeek: z.number().int().min(1).max(7).optional(),
  targetDeadline: z.string().datetime().optional(),
  approveLearningPath: z.boolean().default(false),
});

export type CreatePlacementTestInput = z.infer<typeof CreatePlacementTestSchema>;
export type UpdatePlacementTestInput = z.infer<typeof UpdatePlacementTestSchema>;
export type ConfirmPlacementSubmissionInput = z.infer<typeof ConfirmPlacementSubmissionSchema>;
export type AssignPlacementSubmissionInput = z.infer<typeof AssignPlacementSubmissionSchema>;
export type GradePlacementSubmissionInput = z.infer<typeof GradePlacementSubmissionSchema>;
export type PlacementQuestionDto = z.infer<typeof PlacementQuestionSchema>;
export type PlacementSectionDto = z.infer<typeof PlacementSectionSchema>;
