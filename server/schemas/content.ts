import { z } from 'zod';

export const ChapterCodeSchema = z.string().regex(/^(ch[1-4]|cd[1-3])$/, {
  message: 'chapterCode phải thuộc ch1..ch4 hoặc cd1..cd3',
});

export const BilingualTextSchema = z.object({
  vi: z.string(),
  en: z.string().nullable(),
});

export const VocabItemSchema = z.object({
  vi: z.string(),
  en: z.string(),
});

export const ExampleSchema = z.object({
  id: z.string().min(1),
  sortOrder: z.number().int().positive(),
  question: BilingualTextSchema,
  hint: BilingualTextSchema,
  solution: BilingualTextSchema,
});

export const LessonSchema = z.object({
  id: z.string().min(1),
  displayNo: z.number().int().positive().nullable(),
  sortOrder: z.number().int().positive(),
  title: BilingualTextSchema,
  goal: BilingualTextSchema,
  simKey: z.string().min(1),
  quizTestCode: z.string().min(1),
  slidesUrl: z.string().nullable(),
  pdfUrls: z.array(z.string()),
  knowledgeHtml: BilingualTextSchema,
  summaryEn: z.string().nullable(),
  vocab: z.array(VocabItemSchema),
  examples: z.array(ExampleSchema),
});

export const ChapterFileSchema = z.object({
  schemaVersion: z.literal('1.0'),
  id: z.number().int().min(1).max(7),
  code: ChapterCodeSchema,
  kind: z.enum(['chapter', 'topic']),
  romanNumeral: z.enum(['I', 'II', 'III']).nullable(),
  sortOrder: z.number().int().min(1).max(7),
  color: z.string().min(1),
  icon: z.string().min(1),
  title: BilingualTextSchema,
  description: BilingualTextSchema,
  chapterTestCode: z.string().min(1),
  lessons: z.array(LessonSchema).min(1),
});

export const ChapterLessonSummarySchema = z.object({
  id: z.string().min(1),
  displayNo: z.number().int().positive().nullable(),
  sortOrder: z.number().int().positive(),
  title: BilingualTextSchema,
  simKey: z.string().min(1),
  quizTestCode: z.string().min(1),
});

export const ChapterSummarySchema = z.object({
  id: z.number().int().min(1).max(7),
  code: ChapterCodeSchema,
  kind: z.enum(['chapter', 'topic']),
  romanNumeral: z.enum(['I', 'II', 'III']).nullable(),
  sortOrder: z.number().int().min(1).max(7),
  color: z.string().min(1),
  icon: z.string().min(1),
  title: BilingualTextSchema,
  description: BilingualTextSchema,
  chapterTestCode: z.string().min(1),
  chapterTestMeta: z.object({
    questionCount: z.number().int().nonnegative(),
    timeLimitSec: z.number().int().positive().nullable(),
  }),
  lessons: z.array(ChapterLessonSummarySchema),
});

export const OptionSchema = z.object({
  index: z.number().int().nonnegative(),
  vi: z.string(),
  en: z.string().nullable(),
});

export const AnswerKeySchema = z.object({
  correctIndex: z.number().int().nonnegative().optional(),
  correctBooleans: z.array(z.boolean()).optional(),
  expectedValue: z.string().optional(),
  tolerance: z.number().nonnegative().optional(),
  rubric: z.record(z.string()).optional(),
});

export const QuestionTypeSchema = z.enum([
  'mcq',
  'true_false',
  'short_answer',
  'open',
]);

export const QuestionSchema = z
  .object({
    code: z.string().min(1),
    sortOrder: z.number().int().positive(),
    type: QuestionTypeSchema,
    points: z.number().positive(),
    prompt: BilingualTextSchema,
    imageUrl: z.string().nullable(),
    options: z.array(OptionSchema),
    answerKey: AnswerKeySchema,
    explanation: BilingualTextSchema,
  })
  .superRefine((q, ctx) => {
    if (q.type === 'mcq') {
      if (q.options.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['options'],
          message: `Câu hỏi MCQ "${q.code}" phải có ít nhất 2 phương án.`,
        });
      }
      if (
        typeof q.answerKey.correctIndex !== 'number' ||
        q.answerKey.correctIndex < 0 ||
        q.answerKey.correctIndex >= q.options.length
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['answerKey', 'correctIndex'],
          message: `correctIndex của câu "${q.code}" nằm ngoài phạm vi options (0..${q.options.length - 1}).`,
        });
      }
    }
  });

export const PublicQuestionSchema = z.object({
  code: z.string().min(1),
  sortOrder: z.number().int().positive(),
  type: QuestionTypeSchema,
  points: z.number().positive(),
  prompt: BilingualTextSchema,
  imageUrl: z.string().nullable(),
  options: z.array(OptionSchema),
});

export const TestTypeSchema = z.enum(['quiz', 'chapter_test', 'exam', 'pisa']);

export const TestItemSchema = z.object({
  code: z.string().min(1),
  chapterId: z.number().int().min(1).max(7),
  lessonCode: z.string().nullable(),
  testType: TestTypeSchema,
  title: BilingualTextSchema,
  timeLimitSec: z.number().int().positive().nullable(),
  maxScore: z.number().positive(),
  questions: z.array(QuestionSchema).min(1),
});

export const PublicTestItemSchema = z.object({
  code: z.string().min(1),
  chapterId: z.number().int().min(1).max(7),
  lessonCode: z.string().nullable(),
  testType: TestTypeSchema,
  title: BilingualTextSchema,
  timeLimitSec: z.number().int().positive().nullable(),
  maxScore: z.number().positive(),
  questions: z.array(PublicQuestionSchema),
});

export const TestFileSchema = z.object({
  schemaVersion: z.literal('1.0'),
  chapterId: z.number().int().min(1).max(7),
  chapterCode: ChapterCodeSchema,
  tests: z.array(TestItemSchema).min(1),
});

export type ChapterCode = z.infer<typeof ChapterCodeSchema>;
export type BilingualText = z.infer<typeof BilingualTextSchema>;
export type ChapterFile = z.infer<typeof ChapterFileSchema>;
export type ChapterSummary = z.infer<typeof ChapterSummarySchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type PublicQuestion = z.infer<typeof PublicQuestionSchema>;
export type TestItem = z.infer<typeof TestItemSchema>;
export type PublicTestItem = z.infer<typeof PublicTestItemSchema>;
export type TestFile = z.infer<typeof TestFileSchema>;
